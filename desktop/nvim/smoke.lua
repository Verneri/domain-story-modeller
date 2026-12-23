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
request('story.layout', {document=doc})
request('editor.fit', {document=doc})
assert(request('editor.status', {}).document==doc)
print('Neovim JSON-RPC test passed')
