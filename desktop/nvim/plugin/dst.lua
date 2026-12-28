if vim.g.loaded_dst then return end
vim.g.loaded_dst = true
local command = vim.api.nvim_create_user_command
local function open(live)
  return function(opts)
    require('dst').open(opts.args == '' and 'occurrences' or opts.args, live)
  end
end
local views = {nargs = '?', complete = function() return {'occurrences', 'shared'} end}
command('DstOpenEgon', open(false), views)
command('DstPreview', open(true), views)
command('DstPreviewStop', function() require('dst').stop() end, {})
command('DstLayout', function() require('dst').command('story.layout') end, {})
command('DstFit', function() require('dst').command('editor.fit') end, {})
command('DstSelect', function(opts)
  local n = assert(tonumber(opts.args), 'Expected a sentence position')
  require('dst').command('story.select', n)
end, {nargs = 1})
command('DstReplay', function(opts)
  local n
  if opts.args ~= '' then n = assert(tonumber(opts.args), 'Expected a replay step') end
  require('dst').command('story.replay', n)
end, {nargs = '?'})
command('DstReview', function() require('dst').review() end, {})
command('DstApply', function() require('dst').apply() end, {})
command('DstReject', function() require('dst').reject() end, {})
command('DstReceive', function() require('dst').receive(false) end, {})
command('DstStatus', function() require('dst').show_status() end, {})
