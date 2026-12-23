-- Locate the host block only. DST syntax belongs to dst-preview.
local api = vim.api
local ns = api.nvim_create_namespace('dst.blocks')
local M = {}

local function opening(line, org)
  line = line:lower()
  if org then
    local lang = line:match('^%s*#%+begin_src%s+(%S+)')
    if lang then return lang, '^%s*#%+end_src%s*$', 0 end
    return
  end
  local indent, fence, info = line:match('^( ? ? ?)(```+)%s*(.*)$')
  if fence and info:find('`', 1, true) then return end
  if not fence then indent, fence, info = line:match('^( ? ? ?)(~~~+)%s*(.*)$') end
  if fence then
    local close = '^ ? ? ?' .. fence .. fence:sub(1, 1) .. '*%s*$'
    return info:match('^%S+') or '', close, #indent
  end
end

function M.clear(buf)
  if api.nvim_buf_is_loaded(buf) then api.nvim_buf_clear_namespace(buf, ns, 0, -1) end
end

function M.capture(buf)
  local ft = vim.bo[buf].filetype
  local ext = vim.fn.fnamemodify(api.nvim_buf_get_name(buf), ':e'):lower()
  local org = ft == 'org' or ext == 'org'
  if not org and ft ~= 'markdown' and ext ~= 'md' and ext ~= 'markdown' then
    return {dst = ft == 'dst' or ext == 'dst'}
  end
  local cursor = api.nvim_win_get_cursor(0)[1]
  local lang, close, first
  for i, line in ipairs(api.nvim_buf_get_lines(buf, 0, -1, false)) do
    if not close then
      if i > cursor then break end
      lang, close = opening(line, org)
      first = i
    elseif line:lower():match(close) then
      if lang == 'dst' and i >= cursor then
        local function mark(row)
          return api.nvim_buf_set_extmark(buf, ns, row - 1, 0, {
            end_row = row, end_col = 0, invalidate = true, end_right_gravity = false,
          })
        end
        return {dst = true, org = org, first = mark(first), last = mark(i)}
      end
      close = nil
    end
  end
  return nil, 'Place the cursor in a closed dst block.'
end

function M.read(buf, input)
  if not input.first then
    local text = table.concat(api.nvim_buf_get_lines(buf, 0, -1, false), '\n')
    return text .. (vim.bo[buf].endofline and '\n' or ''), 0
  end
  local function row(id)
    local pos = api.nvim_buf_get_extmark_by_id(buf, ns, id, {details = true})
    if pos[3] and not pos[3].invalid then return pos[1] end
  end
  local first, last = row(input.first), row(input.last)
  if not first or not last or first >= last then return nil, first or 0 end
  local lines = api.nvim_buf_get_lines(buf, first, last + 1, false)
  local lang, close, indent = opening(table.remove(lines, 1), input.org)
  if lang ~= 'dst' or not table.remove(lines):lower():match(close) then return nil, first end
  for i, line in ipairs(lines) do
    if line:lower():match(close) then return nil, first + i end
    lines[i] = line:gsub('^' .. (' ?'):rep(indent), '')
  end
  return table.concat(lines, '\n') .. '\n', first + 1
end

return M
