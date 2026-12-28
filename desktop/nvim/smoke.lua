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
if vim.env.DSM_RECOVERY_SMOKE then
  return assert(loadfile(root .. '/recovery-smoke.lua'))(request)
end
if vim.env.DSM_RECEIVE_SMOKE then
  local home = vim.fn.fnamemodify(arg[1], ':h:h:h')
  local binary = vim.env.DSM_MCP_BINARY or root .. '/../src-tauri/target/debug/domain-story-modeller'
  local args={domain='library',name='receive-test',sentences={{sequenceNumber=1,edges={{from={actor='clerk'},to={workObject='book'},label='reads'}}}}}
  local function propose()
    local frames = {
      {id=1,method='initialize',params={protocolVersion='2025-11-25'}},
      {method='notifications/initialized'},
      {id=2,method='tools/call',params={name='dsm_propose_story',arguments=args}},
    }
    local input=''
    for _,frame in ipairs(frames) do
      frame.jsonrpc='2.0'
      input=input .. vim.json.encode(frame) .. '\n'
    end
    local proc=vim.system({binary,'--mcp-proposals'},{env={HOME=home},stdin=input,text=true}):wait(15000)
    assert(proc.code==0,proc.stderr)
    local result=vim.json.decode(vim.split(proc.stdout,'\n')[2]).result
    assert(not result.isError,result.content[1].text)
    assert(vim.json.decode(result.content[1].text).queued)
  end
  -- A hidden WebView can throttle the simulated review. Wait for the
  -- actual decision before checking that the receiver protected the buffer.
  local function decision(accepted)
    local deadline=vim.uv.hrtime()+10000000000
    repeat
      vim.wait(150)
      local status=request('editor.status',{})
      if status.proposal==vim.NIL and (status.document~=vim.NIL)==accepted then return status end
    until vim.uv.hrtime()>=deadline
    error('Timed out waiting for Egon review')
  end
  vim.cmd('DstReceive')
  propose()
  decision(false)
  assert(vim.fn.getline(1)=='','reject')
  vim.api.nvim_buf_set_lines(0,0,-1,false,{'manual'})
  propose()
  local status=decision(true)
  assert(vim.fn.getline(1)=='manual','overwrote manual text')
  assert(status.reviewIn=='Egon',vim.inspect(status))
  request('story.proposeNew',args,-32005)
  vim.cmd('enew!')
  vim.cmd('DstReceive')
  assert(vim.wait(4000,function() return vim.bo.filetype=='yaml' end),'receive')
  assert(vim.bo.modified and not vim.bo.modeline and vim.fn.getline(1):find('apiVersion'))
  vim.cmd('enew!')
  vim.cmd('DstPreview')
  assert(vim.wait(5000,function() return vim.b.dst_story and vim.b.dst_story.sentences==1 end),'attach')
  assert(request('editor.status',{}).reviewIn=='Neovim')
  vim.cmd('DstPreviewStop')
  print('New MCP story, reject, accept, buffer protection, receive and live handoff passed')
  return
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
-- Launch a real stdio client against the hidden WebView. The source buffer
-- stays unchanged until the user action simulated by DstApply.
do
  local api = vim.api
  local buf = api.nvim_get_current_buf()
  local function source() return table.concat(api.nvim_buf_get_lines(buf,0,-1,false),'\n') end
  local original = source()
  local home = vim.fn.fnamemodify(arg[1], ':h:h:h')
  local binary = vim.env.DSM_MCP_BINARY or root .. '/../src-tauri/target/debug/domain-story-modeller'
  local function propose()
    local snapshot = request('story.inspect',{document=doc})
    local changes = {}
    for _,e in ipairs(snapshot.elements) do
      if e.name=='clerk' then table.insert(changes,{op='rename_actor',actor=e.uuid,name='staff'}) end
      if e.name=='reads' then table.insert(changes,{op='change_label',edge=e.uuid,label='checks'}) end
    end
    assert(#changes==2)
    local frames = {
      {id=1,method='initialize',params={protocolVersion='2025-11-25'}},
      {method='notifications/initialized'},
      {id=2,method='tools/call',params={name='dsm_propose_changes',arguments={document=doc,changes=changes}}},
    }
    local input=''
    for _,frame in ipairs(frames) do
      frame.jsonrpc='2.0'
      input=input .. vim.json.encode(frame) .. '\n'
    end
    local proc=vim.system({binary,'--mcp'},{env={HOME=home},stdin=input,text=true}):wait(12000)
    assert(proc.code==0,proc.stderr)
    local result=vim.json.decode(vim.split(proc.stdout,'\n')[2]).result
    assert(not result.isError,result.content[1].text)
    assert(vim.json.decode(result.content[1].text).queued)
    assert(source()==original and request('editor.status',{}).document==doc)
    vim.cmd('DstReview')
    assert(vim.wait(4000,function() return vim.bo.filetype=='diff' end))
    assert(vim.fn.getline(1):find('MCP proposal'))
  end
  propose()
  vim.cmd('DstReject')
  assert(vim.wait(4000, function() return api.nvim_get_current_buf()==buf end),'reject')
  assert(source()==original and request('editor.status',{}).proposal==vim.NIL)
  propose()
  vim.cmd('DstApply')
  assert(vim.wait(10000,function()
    return api.nvim_get_current_buf()==buf and vim.b.dst_story.document~=doc
  end),'MCP review refresh')
  assert(source():find('staff') and source():find('checks') and not source():find('clerk'))
  doc=vim.b.dst_story.document
  api.nvim_buf_set_lines(buf,0,-1,false,vim.split(original,'\n'))
  print('MCP proposal, reject and accepted Neovim refresh passed')
end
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
-- A diagram-js rename is exported to an unsaved YAML buffer. A second
-- editor command changes the label while the diff is still open.
do
  local api = vim.api
  local buf = api.nvim_get_current_buf()
  local function source() return table.concat(api.nvim_buf_get_lines(buf, 0, -1, false), '\n') end
  local function reviewing() return api.nvim_get_current_buf() ~= buf and vim.bo.filetype == 'diff' end
  local function open_review()
    vim.cmd('DstReview')
    assert(vim.wait(4000, reviewing), 'expected a diff split')
    assert(not vim.bo.modifiable and vim.bo.buftype == 'nofile')
    assert(table.concat(api.nvim_buf_get_lines(0, 0, -1, false), '\n'):find('librarian'))
  end
  local function wait_for_name(name)
    assert(vim.wait(5000, function()
      for _, o in ipairs(request('story.inspect', {document=doc}).elements) do
        if o.name == name then return true end
      end
      return false
    end, 100), 'missing editor edit ' .. name)
  end
  api.nvim_buf_set_lines(buf, 3, 4, false, {'name: review-test'})
  api.nvim_win_set_cursor(0, {1, 0})
  local original = source()
  vim.cmd('DstPreview')
  assert(vim.wait(10000, function() return vim.b.dst_story.document ~= doc end))
  doc = vim.b.dst_story.document
  wait_for_name('librarian')
  local function identities()
    local snapshot = request('story.inspect', {document=doc})
    local ids = {}
    for _, o in ipairs(snapshot.elements) do
      assert(type(o.uuid) == 'string' and not ids[o.uuid])
      ids[o.uuid] = o.name
    end
    for _, sentence in ipairs(snapshot.sentences) do
      assert(type(sentence.uuid) == 'string' and not ids[sentence.uuid])
      ids[sentence.uuid] = sentence.number
    end
    return ids
  end
  request('story.review', {document=doc,text='wrong source'}, -32004)
  open_review()
  vim.cmd('DstReject')
  assert(vim.wait(4000, function() return api.nvim_get_current_buf()==buf end),'reject')
  assert(source() == original and api.nvim_get_current_buf() == buf)
  local notify = vim.notify
  local conflict
  vim.notify = function(msg, level)
    if level == vim.log.levels.ERROR then conflict = msg else notify(msg,level) end
  end
  request('story.select', {document=doc,index=2})
  assert(vim.wait(4000, function()
    return request('story.review',{document=doc,text=original .. '\n'}).refresh == false
  end, 150), 'custom color should prevent reimport')
  open_review()
  request('story.select', {document=doc,index=1})
  wait_for_name('checks')
  local edited_ids = identities()
  vim.cmd('DstApply')
  assert(vim.wait(4000, function() return conflict ~= nil end), 'missing diagram conflict')
  assert(conflict:find('Diagram changed') and source() == original, conflict)
  conflict = nil
  open_review()
  api.nvim_buf_set_lines(buf, 0, 0, false, {'# unsaved'})
  vim.cmd('DstApply')
  assert(conflict and conflict:find('Source changed') and source() == '# unsaved\n' .. original)
  vim.notify = notify
  api.nvim_buf_set_lines(buf, 0, 1, false, {})
  api.nvim_exec_autocmds('TextChanged',{buffer=buf})
  assert(vim.wait(2000, function() return vim.b.dst_story.version == api.nvim_buf_get_changedtick(buf) end))
  vim.cmd('let &l:undolevels = &l:undolevels')
  open_review()
  vim.cmd('DstApply')
  assert(vim.wait(10000, function() return not reviewing() and vim.b.dst_story.document ~= doc end), 'accepted refresh')
  doc = vim.b.dst_story.document
  assert(vim.deep_equal(identities(), edited_ids), 'UUIDs must survive accepted rename and label edit')
  local _, count = source():gsub('librarian', '')
  assert(count == 3 and not source():find('clerk') and source():find('checks') and vim.bo.modified)
  local unchanged = request('story.review', {document=doc,text=source() .. '\n'})
  assert(unchanged.text == source() .. '\n')
  request('story.open', {document=doc,version=vim.b.dst_story.version,incremental=true,
    review=unchanged.review,text=source() .. '\n# not reviewed'}, -32005)
  vim.cmd('DstPreviewStop')
  vim.cmd('undo')
  assert(source() == original, 'single undo')
  print('YAML review, reject, diagram and source conflicts, apply and single undo passed')
end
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
  vim.cmd('DstReview')
  assert(failed and vim.bo.filetype == 'dst', 'DST source cannot be rewritten as YAML')
  failed = false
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
