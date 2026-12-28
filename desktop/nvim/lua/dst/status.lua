-- Keep actionable state visible without replacing the user's statusline.
local api = vim.api
local M = {}
local win, label

local function hide()
  if win and api.nvim_win_is_valid(win) then api.nvim_win_close(win, true) end
  win, label = nil, nil
end

function M.text(s)
  if not s then return 'Stopped' end
  local parts = {}
  if s.problem then table.insert(parts, s.problem) end
  if s.review then
    table.insert(parts, 'Reviewing')
  elseif s.proposal then
    table.insert(parts, 'Review pending · :DstReview')
  end
  if s.notice then table.insert(parts, s.notice) end
  if #parts == 0 then return s.started and 'Connected' or 'Waiting' end
  return table.concat(parts, ' · ')
end

function M.update(s)
  if not s or s.stopped then return end
  local text = M.text(s):gsub('[\r\n]+', ' ')
  if text == 'Connected' or text == 'Waiting' then return hide() end
  if win and api.nvim_win_is_valid(win) and api.nvim_win_get_tabpage(win) == api.nvim_get_current_tabpage()
      and text == label then return end
  hide()
  local buf = api.nvim_create_buf(false, true)
  vim.bo[buf].bufhidden = 'wipe'
  api.nvim_buf_set_lines(buf, 0, -1, false, {' DSM · ' .. text .. ' '})
  vim.bo[buf].modifiable = false
  local width = math.min(vim.o.columns, vim.fn.strdisplaywidth(' DSM · ' .. text .. ' '))
  win = api.nvim_open_win(buf, false, {relative='editor', row=math.max(0, vim.o.lines-vim.o.cmdheight-2),
    col=vim.o.columns-width, width=width, height=1, focusable=false, style='minimal', noautocmd=true, zindex=45})
  vim.wo[win].winhighlight = 'NormalFloat:StatusLine'
  label = text
end

function M.stop(s)
  s.stopped = true
  hide()
end

return M
