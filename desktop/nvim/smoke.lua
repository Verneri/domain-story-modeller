local root = vim.fn.fnamemodify(debug.getinfo(1, 'S').source:sub(2), ':p:h')
vim.opt.runtimepath:prepend(root)
vim.g.dst_rpc_dir = assert(arg[1])
dofile(root .. '/plugin/dst.lua')
local function request(method, params, code)
  local done, result, err
  require('dst').request(method, params, function(r, e) result, err, done = r, e, true end)
  assert(vim.wait(36000, function() return done end), 'timeout')
  assert((err or {}).code == code, method .. ': ' .. vim.inspect(err))
  return result
end
request('editor.status', {})
request('other', {}, -32601)
request('story.open', {text = 'invalid', version = 0}, -32000)
vim.api.nvim_buf_set_lines(0, 0, -1, false, {
  'apiVersion: schema.esdm.io/domain-storytelling/v1',
  'kind: domain-story',
  'scope: {domain: orders}',
  'name: test',
  'sentences:',
  '  - sequenceNumber: 2',
  '    edges: [{from: {actor: clerk}, to: {workObject: form}, label: reads}]',
  '  - sequenceNumber: 1',
  '    edges: [{from: {actor: clerk}, to: {workObject: form}, label: prepares}]',
})
vim.cmd('DstOpenEgon')
assert(vim.wait(15000, function() return vim.b.dst_story ~= nil end), 'open')
local state = vim.b.dst_story
assert(state.sentences == 2 and state.title == 'test')
request('story.open', {text='ignored', version=0, document=state.document}, -32004)
request('story.open', {text='ignored', version=10}, -32005)
vim.cmd('DstReplay')
assert(vim.wait(3000, function() return vim.fn.line('.') == 8 end), 'first replay step')
vim.cmd('DstSelect 1')
assert(vim.wait(3000, function() return vim.fn.line('.') == 6 end), 'source selection')
vim.cmd('DstOpenEgon shared')
assert(vim.wait(12000, function() return vim.b.dst_story.document ~= state.document end), 'refresh')
request('story.layout', {document=state.document}, -32004)
local doc = vim.b.dst_story.document
request('story.select', {document=doc, index=2}, -32602)
local step=request('story.replay', {document=doc,index=1})
assert(step.number==2 and #step.ids==3)
-- The hidden WebView responds to sentence 2 by moving and pinning a node
-- and selecting the first arrow. After a refresh it checks the pin and
-- position before selecting the new third arrow.
vim.api.nvim_buf_set_lines(0, 3, 4, false, {'name: sync-test'})
vim.api.nvim_win_set_cursor(0, {9, 0})
vim.cmd('DstPreview')
assert(vim.wait(10000, function() return vim.fn.line('.') == 6 end), 'cursor → selection → cursor')
vim.api.nvim_buf_set_lines(0, -1, -1, false, {
  '  - sequenceNumber: 3',
  '    edges: [{from: {actor: clerk}, to: {workObject: receipt}, label: sends}]',
})
vim.api.nvim_exec_autocmds('TextChanged', {buffer = 0})
assert(vim.wait(10000, function() return vim.fn.line('.') == 10 end), 'pinned incremental refresh')
assert(vim.b.dst_story.sentences == 3)
doc = vim.b.dst_story.document
vim.cmd('DstPreviewStop')
print('Two-way navigation and pinned incremental layout passed')
if vim.env.DSM_DST_PREVIEW and vim.env.DSM_DST_FIXTURE then
  vim.g.dst_preview_cli = vim.env.DSM_DST_PREVIEW
  vim.bo.filetype = 'dst'
  vim.api.nvim_buf_set_lines(0, 0, -1, false, vim.fn.readfile(vim.env.DSM_DST_FIXTURE))
  vim.cmd('DstOpenEgon')
  assert(vim.wait(12000, function() return vim.b.dst_story.document ~= doc end), 'DST open')
  doc = vim.b.dst_story.document
  assert(vim.b.dst_story.sentences == 4)
  vim.cmd('DstReplay 3')
  assert(vim.wait(3000, function() return vim.fn.line('.') == 10 end), 'DST line 10')
  local third = request('story.select', {document=doc, index=2})
  assert(third.number == 45 and #third.ids == 5)
  local original = vim.notify
  local failed = false
  vim.notify = function(_, level) if level == vim.log.levels.ERROR then failed = true end end
  vim.api.nvim_buf_set_lines(0, 0, -1, false, {'invalid'})
  vim.cmd('DstOpenEgon')
  assert(vim.wait(4000, function() return failed end), 'invalid DST rejected')
  vim.notify = original
  assert(request('editor.status', {}).document == doc)
  print('DST trace and invalid-input check passed')
  local fixture = vim.fn.readfile(vim.env.DSM_DST_FIXTURE)
  local function edit(first, last, lines)
    vim.api.nvim_buf_set_lines(0, first, last, false, lines)
    vim.api.nvim_exec_autocmds('TextChangedI', {buffer = 0})
  end
  local function updated()
    return vim.b.dst_story.version == vim.api.nvim_buf_get_changedtick(0)
  end
  local function opened()
    assert(vim.wait(10000, updated), 'live refresh ' .. vim.inspect(vim.diagnostic.get(0)))
    assert(doc ~= vim.b.dst_story.document)
    doc = vim.b.dst_story.document
  end
  vim.g.dst_preview_delay_ms = 50
  vim.bo.filetype = 'markdown'
  local lines = {'# Notes', '````md', '```dst', 'example', '```', '````', '  ~~~dst'}
  for _, line in ipairs(fixture) do table.insert(lines, '  ' .. line) end
  vim.list_extend(lines, {'  ~~~~', 'private notes', '```dst', 'invalid', '```'})
  edit(0, -1, lines)
  vim.api.nvim_win_set_cursor(0, {8, 0})
  vim.cmd('DstPreview shared')
  opened()
  vim.api.nvim_win_set_cursor(0, {1, 0})
  edit(0, 0, {'prose'})
  assert(vim.wait(1500, updated) and vim.b.dst_story.document == doc, 'prose edit')
  vim.cmd('DstReplay 3')
  assert(vim.wait(3000, function() return vim.fn.line('.') == 18 end), 'Markdown source offset')
  edit(8, 9, {'invalid'})
  local ns = vim.api.nvim_create_namespace('dst.preview')
  local function errors() return vim.diagnostic.get(0, {namespace = ns}) end
  assert(vim.wait(4000, function() return #errors() == 1 end), 'live diagnostic')
  assert(errors()[1].lnum == 8 and request('editor.status', {}).document == doc)
  edit(8, 9, {'story temporary'})
  edit(8, 9, {'story updated'})
  opened()
  assert(#errors() == 0 and vim.b.dst_story.title == 'updated')
  edit(8, 9, {'story stopped'})
  vim.cmd('DstPreviewStop')
  vim.wait(200)
  assert(not updated() and request('editor.status', {}).document == doc)
  vim.bo.filetype = 'org'
  lines = {'* Story', '#+BEGIN_SRC dst :results silent'}
  vim.list_extend(lines, fixture)
  vim.list_extend(lines, {'#+END_SRC', '* Notes'})
  edit(0, -1, lines)
  vim.api.nvim_win_set_cursor(0, {3, 0})
  vim.cmd('DstPreview')
  opened()
  vim.cmd('DstSelect 3')
  assert(vim.wait(3000, function() return vim.fn.line('.') == 12 end), 'Org source offset')
  edit(2 + #fixture, 3 + #fixture, {'broken'})
  assert(vim.wait(1500, function() return #errors() == 1 end), 'broken block')
  assert(request('editor.status', {}).document == doc)
  vim.cmd('DstPreviewStop')
  print('Markdown and Org live preview tests passed')
end
request('story.layout', {document=doc})
request('editor.fit', {document=doc})
assert(request('editor.status', {}).document==doc)
print('Neovim JSON-RPC test passed')
