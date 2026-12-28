-- Keep the proposal in memory. The diff window is display-only and its
-- contents never become the source of the accepted edit.
local M = {}
local status = require('dst.status')
local api = vim.api
local input = require('dst.input')

local function fail(message)
  vim.notify(message, vim.log.levels.ERROR, {title = 'Domain Story Modeller'})
end

function M.close(s)
  local r = s and s.review
  if not r then return end
  s.review = nil
  status.update(s)
  if r.diff and api.nvim_buf_is_valid(r.diff) then
    api.nvim_buf_delete(r.diff, {force = true})
  end
end

local function unchanged(s, r)
  return api.nvim_buf_is_loaded(s.buf)
    and api.nvim_buf_get_changedtick(s.buf) == r.version
    and (vim.b[s.buf].dst_story or {}).document == r.document
    and input.read(s.buf, s.input) == r.source
end

local function show(s, r)
  local diff = (vim.text and vim.text.diff or vim.diff)(r.source, r.text, {
    result_type = 'unified', ctxlen = 3,
  })
  local lines = {'Apply with :DstApply or reject with :DstReject (q)', '',
    '--- Neovim YAML', '+++ Editor YAML'}
  if r.proposal then
    table.insert(lines, 1, 'MCP proposal. Check the entire diff before applying.')
  end
  if r.refresh == false then
    table.insert(lines, 2, 'Editor will stay open without refreshing. Save its layout separately.')
  end
  vim.list_extend(lines, vim.split(diff, '\n', {plain = true}))
  local buf = api.nvim_create_buf(false, true)
  r.diff = buf
  api.nvim_buf_set_lines(buf, 0, -1, false, lines)
  vim.bo[buf].buftype = 'nofile'
  vim.bo[buf].bufhidden = 'wipe'
  vim.bo[buf].swapfile = false
  vim.bo[buf].modifiable = false
  vim.bo[buf].filetype = 'diff'
  api.nvim_create_autocmd('BufWipeout', {buffer = buf, once = true, callback = function()
    if s.review == r then s.review = nil; vim.schedule(function() status.update(s) end) end
  end})
  vim.keymap.set('n', 'q', function() M.reject(s) end, {buffer = buf})
  api.nvim_open_win(buf, true, {split = 'below', win = 0})
end

function M.start(s, request, accepted)
  if not s or s.buf ~= api.nvim_get_current_buf() or not s.started or s.input.dst then
    return fail('Open a standalone ESDM YAML buffer with :DstPreview or :DstOpenEgon first.')
  end
  if s.review then return fail('Finish the current review first.') end
  local state = vim.b[s.buf].dst_story
  if not state or state.version ~= api.nvim_buf_get_changedtick(s.buf) then
    return fail('Source changed since preview. Resolve the changes before reviewing.')
  end
  local r = {document = state.document, version = state.version, source = input.read(s.buf, s.input),
    request = request, accepted = accepted}
  s.review = r
  status.update(s)
  request('story.review', {document = r.document, text = r.source}, function(result, err)
    if s.review ~= r then return end
    if err or not unchanged(s, r) or api.nvim_get_current_buf() ~= s.buf
        or result.document ~= r.document or type(result.text) ~= 'string' then
      M.close(s)
      return fail(err and err.message or 'Source changed. Run :DstReview again.')
    end
    if result.text == r.source then
      M.close(s)
      return vim.notify('No semantic changes in the diagram.')
    end
    r.proposal = result.proposal
    s.proposal = r.proposal
    s.problem, s.notice = nil, nil
    r.id, r.text, r.refresh = result.review, result.text, result.refresh
    show(s, r)
  end)
end

local function focused(s, r)
  local buf = api.nvim_get_current_buf()
  return buf == s.buf or buf == r.diff
end

local function current_review(s)
  local r = s and s.review
  if not r or not r.diff or not focused(s, r) then
    fail('Use the active YAML buffer or its :DstReview window.')
    return
  end
  if not r.checking then return r end
end

local function invalidate(s, message)
  s.notice = 'Review invalidated · ' .. message
  s.proposal = nil
  M.close(s)
  fail(message)
end

function M.reject(s)
  local r = current_review(s)
  if not r then return end
  r.checking = true
  r.request('story.rejectReview', {document=r.document, review=r.id}, function(_, err)
    if s.review ~= r then return end
    r.checking = false
    if err then
      if err.code == -32004 then return invalidate(s, err.message) end
      return fail(err.message .. ' Retry :DstReject.')
    end
    s.proposal, s.notice, s.problem = nil, nil, nil
    M.close(s)
  end)
end

function M.apply(s)
  local r = current_review(s)
  if not r then return end
  local function writable()
    return not vim.bo[s.buf].readonly and vim.bo[s.buf].modifiable
  end
  local function valid()
    if not unchanged(s, r) then
      invalidate(s, 'Source changed during review. No changes applied.')
    elseif not focused(s, r) then
      fail('Return to the source or review buffer to apply.')
    elseif not writable() then
      fail('Source buffer is read-only.')
    else
      return true
    end
  end
  if not valid() then return end
  r.checking = true
  -- Reserve the decision only while the editor and buffer checks complete.
  local claim = r.proposal and (tostring(vim.uv.os_getpid()) .. '-' .. tostring(vim.uv.hrtime())) or nil
  local function resolve(applied, attempt)
    if not claim then return end
    attempt = attempt or 1
    r.request('story.resolveReview', {document=r.document, review=r.id, claim=claim, applied=applied}, function(_, err)
      -- The reviewed refresh can rotate the handle before this reply.
      if not err or err.code == -32004 then return end
      if attempt < 6 then
        vim.defer_fn(function() resolve(applied, attempt+1) end, 1000 * attempt)
      else
        fail('Could not confirm the review outcome. ' .. err.message)
      end
    end)
  end
  r.request('story.checkReview', {document = r.document, review = r.id, claim=claim}, function(result, err)
    if s.review ~= r then return resolve(false) end
    r.checking = false
    if err then
      resolve(false)
      if err.code == -32004 or err.code == -32005 then return invalidate(s, err.message) end
      return fail(err.message .. ' Retry :DstApply.')
    end
    if result.review ~= r.id or result.document ~= r.document then
      resolve(false)
      return invalidate(s, 'Review is no longer current.')
    end
    if not valid() then return resolve(false) end
    M.close(s)
    -- Closing the split can trigger user autocmds. Never redirect edits to
    -- whatever buffer a callback happens to focus.
    if s.stopped or s.review or not unchanged(s, r) or not writable() or not focused(s, r) then
      resolve(false)
      return fail('Source or focus changed while closing the review. No changes applied.')
    end
    local text = r.text
    if vim.bo[s.buf].endofline then text = text:gsub('\n$', '') end
    local lines = vim.split(text, '\n', {plain = true})
    local ok, message = pcall(api.nvim_buf_set_lines, s.buf, 0, -1, false, lines)
    if not ok then
      resolve(false)
      return fail(tostring(message))
    end
    resolve(true)
    s.proposal, s.notice, s.problem = nil, nil, nil
    status.update(s)
    r.accepted(r.id, r.refresh)
    vim.notify('YAML updated in memory. Use u to undo or :write to save.')
  end)
end

return M
