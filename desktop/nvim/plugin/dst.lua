if vim.g.loaded_dst then return end
vim.g.loaded_dst = true
local command = vim.api.nvim_create_user_command
command('DstOpenEgon', function(opts)
  require('dst').open(opts.args == '' and 'occurrences' or opts.args)
end, {nargs = '?', complete = function() return {'occurrences', 'shared'} end})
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
