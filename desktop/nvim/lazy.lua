local path = '/Applications/Domain Story Modeller.app/Contents/Resources/nvim'
if not vim.uv.fs_stat(path .. '/plugin/dst.lua') then return {} end
return { { dir = path, name = 'domain-story-modeller', lazy = false } }
