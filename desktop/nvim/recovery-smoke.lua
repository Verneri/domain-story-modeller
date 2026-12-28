-- Headless Neovim against an isolated Tauri WebView and restartable RPC.
local request = ...
local api = vim.api
local dst = require('dst')
local buf = api.nvim_get_current_buf()
local state = function() return vim.b[buf].dst_story end
local function wait(label, predicate)
  assert(vim.wait(10000, predicate, 30), label .. ' / ' .. dst.status())
end
local function synced()
  return state() and state().version == api.nvim_buf_get_changedtick(buf)
end
local function edit(lines)
  api.nvim_buf_set_lines(buf, 0, -1, false, lines)
  api.nvim_exec_autocmds('TextChanged', {buffer=buf})
end
local function source()
  return table.concat(api.nvim_buf_get_lines(buf, 0, -1, false), '\n')
end
local function pending()
  return dst.status():find('Review pending', 1, true) ~= nil
end
local function propose()
  local data=request('story.propose',{document=state().document, changes={{
    op='add_sentence', sentence={sequenceNumber=2,edges={{from={actor='reader'},to={workObject='notice'},label='reads'}}}
  }}})
  assert(data.queued)
  wait('pending', pending)
  return data.proposal
end
local function review()
  vim.cmd('DstReview')
  wait('diff',function() return vim.bo.filetype=='diff' end)
end
local function reject()
  vim.cmd('DstReject')
  wait('reject',function() return dst.status()=='Connected' and api.nvim_get_current_buf()==buf end)
  assert(request('editor.status',{}).proposal==vim.NIL)
end
local lines={
  'apiVersion: schema.esdm.io/domain-storytelling/v1',
  'kind: domain-story',
  'scope: {domain: library}',
  'name: recovery',
  'sentences:',
  '  - sequenceNumber: 1',
  '    edges: [{from: {actor: reader}, to: {workObject: book}, label: borrows}]',
}
vim.g.dst_preview_delay_ms=60
vim.bo.filetype='yaml'
edit(lines)
vim.cmd('DstPreview')
wait('initial preview',synced)
local doc=state().document
for _=1,10 do
  api.nvim_exec_autocmds('FocusLost',{})
  api.nvim_exec_autocmds('FocusGained',{})
end
local other=api.nvim_create_buf(true,false)
api.nvim_set_current_buf(other)
local proposal=propose()
vim.wait(800)
assert(pending() and state().document==doc)
local visible=false
for _,win in ipairs(api.nvim_list_wins()) do
  local line=api.nvim_buf_get_lines(api.nvim_win_get_buf(win),0,1,false)[1]
  if line and line:find('Review pending') then visible=true end
end
assert(visible,'no persistent indicator outside source')
api.nvim_set_current_buf(buf)
review()
vim.cmd('close')
wait('close split keeps proposal',pending)
assert(request('editor.status',{}).proposal==proposal)
review()
local diff=api.nvim_get_current_buf()
local source_win=vim.fn.bufwinid(buf)
api.nvim_set_current_win(source_win)
reject()
assert(not api.nvim_buf_is_valid(diff))
propose()
review()
reject()
local original=source()
local old_notify=vim.notify
local failure
vim.notify=function(msg,level)
  if level==vim.log.levels.ERROR then failure=msg else old_notify(msg,level) end
end
propose()
review()
source_win=vim.fn.bufwinid(buf)
api.nvim_set_current_win(source_win)
vim.bo[buf].readonly=true
vim.cmd('DstApply')
assert(failure and failure:find('read%-only') and source()==original)
vim.bo[buf].readonly=false
failure=nil
vim.cmd('DstApply')
api.nvim_set_current_buf(other)
wait('unrelated focus',function() return failure~=nil end)
assert(source()==original and vim.fn.getline(1)=='')
failure=nil
vim.cmd('DstReject')
assert(failure and dst.status()=='Reviewing')
api.nvim_set_current_buf(buf)
vim.notify=old_notify
vim.cmd('let &l:undolevels = &l:undolevels')
vim.cmd('DstApply')
wait('apply from source',function() return synced() and state().document~=doc end)
assert(source():find('notice') and state().sentences==2)
vim.cmd('undo')
assert(source()==original)
api.nvim_exec_autocmds('TextChanged',{buffer=buf})
wait('undo refresh',synced)
doc=state().document
edit({'broken: ['})
wait('invalid YAML',function() return #vim.diagnostic.get(buf)>0 end)
assert(request('editor.status',{}).document==doc)
lines[4]='name: corrected'
edit(lines)
wait('corrected',synced)
assert(#vim.diagnostic.get(buf)==0 and state().title=='corrected')
propose()
lines[4]='name: edited'
edit(lines)
wait('changed during proposal',synced)
assert(dst.status():find('invalidated') and request('editor.status',{}).proposal==vim.NIL)
vim.cmd('DstStatus')
local home=vim.fn.fnamemodify(arg[1],':h:h:h')
vim.fn.writefile({'restart'},home..'/restart')
wait('disconnected',function() return dst.status():find('Reconnecting')~=nil end)
lines[4]='name: offline'
edit(lines)
wait('reconnected',function() return synced() and state().title=='offline' end)
assert(dst.status()=='Connected')
-- Lose only the response after the import committed. A retry must reuse it.
local real=dst.request
local lost
dst.request=function(method,params,cb)
  if method~='story.open' or lost then return real(method,params,cb) end
  real(method,params,function(result,err)
    assert(not err and result.document)
    lost=result.document
    cb(nil,{message='simulated lost response'})
  end)
end
lines[4]='name: retry'
edit(lines)
wait('idempotent retry',synced)
dst.request=real
assert(lost and state().document==lost)
propose()
review()
vim.cmd('DstApply')
wait('diff apply after reconnect',function() return synced() and state().sentences==2 end)
assert(source():find('notice'))
vim.cmd('DstPreviewStop')
assert(dst.status()=='Stopped')
print('Recovery passed: 10 focus cycles, persistent review, both buffers, conflicts, invalid YAML and RPC restart')
