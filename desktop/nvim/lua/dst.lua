local M = {}
local uv = vim.uv
local counter = 0

local function session()
  local dir = vim.g.dst_rpc_dir or (uv.os_homedir() .. '/Library/Application Support/io.github.verneri.domain-story-modeller')
  local found
  for _, path in ipairs(vim.fn.globpath(dir, 'rpc-*.json', false, true)) do
    local pid = tonumber(path:match('rpc%-(%d+)%.json$'))
    local stat = uv.fs_lstat(path)
    if pid and uv.kill(pid, 0) and stat and stat.type == 'file' and stat.uid == uv.getuid() and stat.mode % 64 == 0 then
      assert(not found, 'Multiple DSM sessions. Stop the extra session first.')
      found = vim.json.decode(table.concat(vim.fn.readfile(path), ''))
    end
  end
  return assert(found, 'Choose File → Start Local JSON-RPC in Domain Story Modeller.')
end

-- One request per socket. Callbacks always run on the Neovim main loop.
function M.request(method, params, callback)
  local ok, info = pcall(session)
  if not ok then return callback(nil, {message = tostring(info)}) end
  counter = counter + 1
  local id = counter
  local args = vim.tbl_extend('force', params, {token = info.token})
  local data = vim.json.encode({jsonrpc = '2.0', id = id, method = method, params = args})
  if #data > 2097152 then return callback(nil, {message = 'Request exceeds 2 MiB'}) end
  local tcp, timer = uv.new_tcp(), uv.new_timer()
  local done = false
  local function finish(line, err)
    if done then return end
    done = true
    timer:close()
    tcp:close()
    vim.schedule(function()
      if err then return callback(nil, {message = err}) end
      local parsed, reply = pcall(vim.json.decode, line)
      if not parsed or type(reply) ~= 'table' or reply.id ~= id then
        return callback(nil, {message = 'Invalid DSM reply'})
      end
      callback(reply.result, reply.error)
    end)
  end
  timer:start(35000, 0, function() finish(nil, 'Editor timed out') end)
  tcp:connect('127.0.0.1', info.port, function(err)
    if done then return end
    if err then return finish(nil, err) end
    tcp:write(data .. '\n', function(e) if e then finish(nil, e) end end)
    local chunks = {}
    tcp:read_start(function(e, chunk)
      if e or not chunk then return finish(nil, e or 'Editor disconnected') end
      chunks[#chunks + 1] = chunk
      if chunk:find('\n', 1, true) then finish(table.concat(chunks)) end
    end)
  end)
end

local function notify(err)
  vim.notify(err.message, vim.log.levels.ERROR, {title = 'Domain Story Modeller'})
end

local api = vim.api
local input = require('dst.input')
local review = require('dst.review')
local diagnostics = api.nvim_create_namespace('dst.preview')
local active, sending, pending

local function cancel_timer(s)
  if s.timer and not s.timer:is_closing() then s.timer:close() end
  s.timer = nil
end

function M.stop()
  local s = active
  active, pending = nil, nil
  if not s then return end
  review.close(s)
  if s.group then api.nvim_del_augroup_by_id(s.group) end
  cancel_timer(s)
  if s.poll then s.poll:close() end
  input.clear(s.buf)
  vim.diagnostic.reset(diagnostics, s.buf)
end

local function source_line(state, index)
  if state.source_map then
    local span = state.source_map['/sentences/' .. index]
    return span and span.line + 1 + state.offset
  end
  return state.lines and state.lines[index + 1]
end

-- Poll only the active, unmodified preview. A sentence highlight selects a
-- group, whereas a single arrow selected in Egon is a navigation request.
local function sync(s)
  local function ready()
    return active == s and s.started and not s.review and not sending and not s.timer
      and api.nvim_get_current_buf() == s.buf and api.nvim_get_mode().mode == 'n'
  end
  if s.polling or not ready() then return end
  local state = vim.b[s.buf].dst_story
  if not state or state.version ~= api.nvim_buf_get_changedtick(s.buf) then return end
  local line = api.nvim_win_get_cursor(0)[1]
  local index
  if line <= s.last_line and line > state.offset then
    for i = 0, state.sentences - 1 do
      local first = source_line(state, i)
      if first and first <= line then index = i end
    end
  end
  local select = index ~= nil and s.index ~= index
  if index == nil then s.index = nil end
  s.polling = true
  M.request(select and 'story.select' or 'editor.status', {document = state.document, index = index}, function(result, err)
    s.polling = false
    if not ready() or state.version ~= api.nvim_buf_get_changedtick(s.buf)
      or (vim.b[s.buf].dst_story or {}).document ~= state.document then return end
    if err and err.code == -32003 then return end
    if err or result.document ~= state.document then
      M.stop()
      return notify(err or {message = 'Editor changed. Live preview stopped.'})
    end
    if type(result.proposal) == 'string' and s.notified ~= result.proposal then
      s.notified = result.proposal
      vim.notify('MCP proposal ready. Run :DstReview to inspect it.')
    end
    if select then
      s.index, s.arrow = index, nil
    elseif api.nvim_win_get_cursor(0)[1] == line then
      local arrow = result.selectedIndex
      if type(arrow) == 'number' and arrow ~= s.arrow then
        local target = source_line(state, arrow)
        if target then
          s.index = arrow
          api.nvim_win_set_cursor(0, {target, 0})
        end
      end
      s.arrow = arrow
    end
  end)
end

local function refresh(s, approved)
  if active ~= s or s.review then return end
  -- Every successful open rotates the document handle, even if the buffer
  -- changed in flight. Wait for that handle before sending the latest edit.
  if sending then pending = s return end
  local buf = s.buf
  local version = api.nvim_buf_get_changedtick(buf)
  if version == s.requested then return end
  s.requested = version
  local function current()
    return active == s and api.nvim_buf_is_loaded(buf) and api.nvim_buf_get_changedtick(buf) == version
  end
  local text, offset = input.read(buf, s.input)
  local function invalid(message, line)
    if not s.live then return notify({message = message}) end
    vim.diagnostic.set(diagnostics, buf, {{
      lnum = math.min(offset + (line or 0), api.nvim_buf_line_count(buf) - 1),
      col = 0, message = message, source = 'DST', severity = vim.diagnostic.severity.ERROR,
    }})
  end
  if not text then return invalid('Check the dst block delimiters or restart :DstPreview.') end
  s.last_line = s.input.first and offset + select(2, text:gsub('\n', '')) or api.nvim_buf_line_count(buf)
  local state = vim.b[buf].dst_story
  if state and s.text == text then
    -- Surrounding prose moved the block. Only source navigation changes.
    state.offset, state.version = offset, version
    vim.b[buf].dst_story = state
    return vim.diagnostic.reset(diagnostics, buf)
  end
  local function send(document, source_map)
    if not current() then return end
    sending = true
    M.request('story.open', {
      text = document, reviewable = not s.input.dst, view = s.view, version = version, document = state and state.document,
      incremental = approved ~= nil or (s.live and s.started) or false, review = approved,
    }, function(result, err)
      sending = false
      if api.nvim_buf_is_loaded(buf) then
        if not err then
          result.source_map, result.offset = source_map, offset
          vim.b[buf].dst_story = result
          s.text = text
          if current() then
            vim.diagnostic.reset(diagnostics, buf)
            if not s.live or not s.started then vim.notify(result.title .. ' · ' .. result.sentences .. ' sentences') end
            s.started, s.index, s.arrow = true, nil, nil
          end
        elseif active == s then
          if approved then
            M.stop()
            notify({message = 'YAML updated in memory. Editor refresh stopped. ' .. err.message})
          elseif err.code == -32000 then
            if current() then invalid(err.message) end
          else
            if err.code == -32004 then vim.b[buf].dst_story = nil end
            M.stop()
            notify(err)
          end
        end
      end
      local next_session = pending
      pending = nil
      if next_session then refresh(next_session) end
    end)
  end
  if not s.input.dst then return send(text) end
  local cli = vim.g.dst_preview_cli or vim.fn.exepath('dst-preview')
  if cli == '' or vim.fn.executable(cli) ~= 1 then
    M.stop()
    return notify({message = 'Set vim.g.dst_preview_cli to the ESDM-LinkML dst-preview executable.'})
  end
  vim.system({cli, '--trace', '-'}, {stdin = text, text = true, timeout = 10000}, vim.schedule_wrap(function(proc)
    if not current() then return end
    if proc.code ~= 0 then
      local parsed, err = pcall(vim.json.decode, proc.stderr)
      if parsed and type(err) == 'table' and err.message then return invalid(err.message, (err.range or {}).line) end
      return invalid(proc.stderr ~= '' and proc.stderr or 'DST parser failed')
    end
    local ok, trace = pcall(vim.json.decode, proc.stdout)
    if not ok or type(trace) ~= 'table' or type(trace.document) ~= 'table' or type(trace.sourceMap) ~= 'table' then
      return invalid('Invalid dst-preview trace')
    end
    send(vim.json.encode(trace.document), trace.sourceMap)
  end))
end

function M.open(view, live)
  M.stop()
  local buf = api.nvim_get_current_buf()
  local source, err = input.capture(buf)
  if not source then return notify({message = err}) end
  local s = {buf = buf, view = view, input = source, live = live}
  active = s
  s.group = api.nvim_create_augroup('DstPreview', {clear = true})
  api.nvim_create_autocmd({'BufUnload', 'BufFilePre'}, {buffer = buf, group = s.group, callback = M.stop})
  if live then
    s.poll = uv.new_timer()
    s.poll:start(350, 350, vim.schedule_wrap(function() sync(s) end))
    api.nvim_create_autocmd({'TextChanged', 'TextChangedI', 'TextChangedP'}, {
      buffer = buf, group = s.group, callback = function()
        cancel_timer(s)
        pending = nil
        local timer
        timer = vim.defer_fn(function()
          if s.timer ~= timer then return end
          s.timer = nil
          refresh(s)
        end, vim.g.dst_preview_delay_ms or 400)
        s.timer = timer
      end,
    })
  end
  refresh(s)
end

function M.review()
  if sending then return notify({message = 'Wait for the current import to finish.'}) end
  local s = active
  review.start(s, M.request, function(id, reload)
    if active == s then
      if reload == false then return M.stop() end
      cancel_timer(s)
      refresh(s, id)
    end
  end)
end

function M.apply() review.apply(active) end
function M.reject() review.close(active) end

function M.command(method, number)
  local buf = vim.api.nvim_get_current_buf()
  local state = vim.b[buf].dst_story
  if not state or state.version ~= vim.api.nvim_buf_get_changedtick(buf) then
    return notify({message = 'Run :DstOpenEgon for this buffer version first.'})
  end
  local index = number and number - 1 or state.next or 0
  M.request(method, {document = state.document, index = index}, function(result, err)
    if err then return notify(err) end
    if vim.api.nvim_get_current_buf() ~= buf or vim.api.nvim_buf_get_changedtick(buf) ~= state.version then return end
    if result.line and (vim.b[buf].dst_story or {}).document == result.document then
      local line = source_line(state, result.index)
      if not line then return notify({message = 'Missing sentence location'}) end
      if active and active.buf == buf then active.index, active.arrow = result.index, nil end
      vim.api.nvim_win_set_cursor(0, {line, 0})
      state.next = (index + 1) % state.sentences
      vim.b[buf].dst_story = state
    end
  end)
end

return M
