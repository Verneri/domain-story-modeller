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

function M.open(view)
  local buf = vim.api.nvim_get_current_buf()
  local state = vim.b[buf].dst_story
  local version = vim.api.nvim_buf_get_changedtick(buf)
  local text = table.concat(vim.api.nvim_buf_get_lines(buf, 0, -1, false), '\n')
  if vim.bo[buf].endofline then text = text .. '\n' end
  local function send(document, source_map)
    if not vim.api.nvim_buf_is_valid(buf) or vim.api.nvim_buf_get_changedtick(buf) ~= version then return end
    M.request('story.open', {text = document, view = view, version = version, document = state and state.document}, function(result, err)
      if not vim.api.nvim_buf_is_valid(buf) then return end
      if err then
        if err.code == -32004 then vim.b[buf].dst_story = nil end
        return notify(err)
      end
      result.source_map = source_map
      vim.b[buf].dst_story = result
      vim.notify(result.title .. ' · ' .. result.sentences .. ' sentences')
    end)
  end
  if not vim.api.nvim_buf_get_name(buf):match('%.dst$') and vim.bo[buf].filetype ~= 'dst' then
    return send(text)
  end
  local cli = vim.g.dst_preview_cli or vim.fn.exepath('dst-preview')
  if cli == '' or vim.fn.executable(cli) ~= 1 then
    return notify({message = 'Set vim.g.dst_preview_cli to the ESDM-LinkML dst-preview executable.'})
  end
  vim.system({cli, '--trace', '-'}, {stdin = text, text = true, timeout = 10000}, vim.schedule_wrap(function(proc)
    if not vim.api.nvim_buf_is_valid(buf) or vim.api.nvim_buf_get_changedtick(buf) ~= version then return end
    if proc.code ~= 0 then return notify({message = proc.stderr ~= '' and proc.stderr or 'DST parser failed'}) end
    local ok, trace = pcall(vim.json.decode, proc.stdout)
    if not ok or type(trace) ~= 'table' or type(trace.document) ~= 'table' or type(trace.sourceMap) ~= 'table' then
      return notify({message = 'Invalid dst-preview trace'})
    end
    send(vim.json.encode(trace.document), trace.sourceMap)
  end))
end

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
      local line = result.line
      if state.source_map then
        local span = state.source_map['/sentences/' .. result.index]
        if not span then return notify({message = 'Missing DST sentence location'}) end
        line = span.line + 1
      end
      vim.api.nvim_win_set_cursor(0, {line, 0})
      state.next = (index + 1) % state.sentences
      vim.b[buf].dst_story = state
    end
  end)
end

return M
