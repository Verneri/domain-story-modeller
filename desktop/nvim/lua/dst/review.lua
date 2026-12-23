-- Keep the proposal in memory. The diff window is display-only and its
-- contents never become the source of the accepted edit.
local M = {}
local api = vim.api
local input = require('dst.input')

local function fail(message)
  vim.notify(message, vim.log.levels.ERROR, {title = 'Domain Story Modeller'})
end

function M.close(s)
  local r = s and s.review
  if not r then return end
  s.review = nil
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
    if s.review == r then s.review = nil end
  end})
  vim.keymap.set('n', 'q', function() M.close(s) end, {buffer = buf})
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
    r.id, r.text, r.refresh = result.review, result.text, result.refresh
    show(s, r)
  end)
end

function M.apply(s)
  local r = s and s.review
  if not r or not r.diff or api.nvim_get_current_buf() ~= r.diff then
    return fail('Use :DstApply in the :DstReview window.')
  end
  if r.checking then return end
  local function conflict(message)
    M.close(s)
    fail(message or 'Source changed during review. No changes applied.')
  end
  if not unchanged(s, r) then return conflict() end
  r.checking = true
  r.request('story.checkReview', {document = r.document, review = r.id}, function(result, err)
    if s.review ~= r then return end
    if err then return conflict(err.message) end
    if result.review ~= r.id or result.document ~= r.document or api.nvim_get_current_buf() ~= r.diff then
      return conflict('Review is no longer current.')
    end
    M.close(s)
    -- Closing the split can trigger user autocmds, so recheck afterwards.
    if not unchanged(s, r) then return conflict() end
    if vim.bo[s.buf].readonly or not vim.bo[s.buf].modifiable then
      return fail('Source buffer is read-only.')
    end
    local text = r.text
    if vim.bo[s.buf].endofline then text = text:gsub('\n$', '') end
    local lines = vim.split(text, '\n', {plain = true})
    api.nvim_buf_set_lines(s.buf, 0, -1, false, lines)
    r.accepted(r.id, r.refresh)
    vim.notify('YAML updated in memory. Use u to undo or :write to save.')
  end)
end

return M
