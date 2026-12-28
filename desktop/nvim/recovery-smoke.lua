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
-- Use separate stdio processes so authorization cannot depend on a
-- long-lived connection shared by multiple ChatGPT conversations.
local function tool(name, args, expect_error)
  local home=vim.fn.fnamemodify(arg[1],':h:h:h')
  local root=vim.fn.fnamemodify(debug.getinfo(1,'S').source:sub(2),':p:h')
  local binary=vim.env.DSM_MCP_BINARY or root..'/../src-tauri/target/debug/domain-story-modeller'
  local lines={}
  for _,frame in ipairs({
    {id=1,method='initialize',params={protocolVersion='2025-11-25'}},
    {method='notifications/initialized'},
    {id=2,method='tools/call',params={name=name,arguments=args}},
  }) do
    frame.jsonrpc='2.0'
    table.insert(lines,vim.json.encode(frame))
  end
  local proc=vim.system({binary,'--mcp-proposals'},{env={HOME=home},stdin=table.concat(lines,'\n')..'\n',text=true}):wait(12000)
  assert(proc.code==0,'MCP subprocess failed')
  local reply=vim.json.decode(vim.split(proc.stdout,'\n')[2])
  assert(reply.result and reply.result.isError==not not expect_error,name)
  if not expect_error then return vim.json.decode(reply.result.content[1].text) end
end
local function offer()
  local data=tool('dsm_add_sentence',{document=state().document,sentence={
    sequenceNumber=2,edges={{from={actor='reader'},to={workObject='notice'},label='reads'}}}})
  assert(data.queued and type(data.withdrawalKey)=='string')
  wait('MCP pending',pending)
  return {document=data.document,proposal=data.proposal,withdrawalKey=data.withdrawalKey}
end
local function withdraw(receipt)
  return tool('dsm_withdraw_proposal',receipt).outcome
end
local function withdrawn()
  return dst.status():find('Proposal withdrawn',1,true) and not pending()
end
local saved=source()
local receipt=offer()
assert(not vim.json.encode(request('editor.status',{})):find(receipt.withdrawalKey,1,true))
assert(not vim.json.encode(request('story.inspect',{document=receipt.document})):find(receipt.withdrawalKey,1,true))
for _,field in ipairs({'document','proposal','withdrawalKey'}) do
  local bad=vim.deepcopy(receipt)
  bad[field]='00000000-0000-4000-8000-000000000000'
  tool('dsm_withdraw_proposal',bad,true)
  assert(request('editor.status',{}).proposal==receipt.proposal)
end
assert(withdraw(receipt)=='withdrawn')
wait('withdraw pending',withdrawn)
vim.cmd('DstStatus')
local next_receipt=offer()
review()
assert(withdraw(receipt)=='withdrawn')
assert(request('editor.status',{}).proposal==next_receipt.proposal)
assert(withdraw(next_receipt)=='withdrawn')
wait('withdraw open review',function() return withdrawn() and api.nvim_get_current_buf()==buf end)
assert(source()==saved)
vim.cmd('DstStatus')
-- Hold the editor response between its atomic decision and the buffer edit.
local race=offer()
local rpc=dst.request
local resume
dst.request=function(method,params,cb)
  if method~='story.checkReview' then return rpc(method,params,cb) end
  rpc(method,params,function(result,err)
    assert(not err and result.review)
    resume=function() cb(result,err) end
  end)
end
review()
vim.cmd('let &l:undolevels = &l:undolevels')
vim.cmd('DstApply')
wait('claim',function() return resume~=nil end)
assert(withdraw(race)=='applying' and source()==saved)
dst.request=rpc
resume()
wait('accepted',function() return synced() and state().document~=race.document end)
assert(withdraw(race)=='accepted' and source():find('notice'))
edit(lines)
wait('restored',synced)
print('MCP withdrawal passed: ownership, replay, open review, concurrent approval and accepted edit')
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
local prior=state().document
local before=request('story.inspect',{document=prior}).sentences
local a,b=before[1].uuid,before[2].uuid
assert(request('story.propose',{document=prior,changes={
  {op='move_sentence',sentenceId=b,anchor=a,position='before'},
  {op='replace_sentence',sentenceId=b,sentence={sequenceNumber=1,edges={{from={actor='reader'},to={workObject='letter'},label='writes'}}}}
}}).queued)
wait('pending move',pending)
review()
vim.cmd('DstApply')
wait('apply move',function() return synced() and state().document~=prior end)
local after=request('story.inspect',{document=state().document}).sentences
assert(after[1].uuid==b and after[2].uuid==a and after[1].number==1)
assert(source():find('writes') < source():find('borrows'))
vim.cmd('DstPreviewStop')
assert(dst.status()=='Stopped')
print('Recovery passed: 10 focus cycles, persistent review, both buffers, conflicts, invalid YAML and RPC restart')
