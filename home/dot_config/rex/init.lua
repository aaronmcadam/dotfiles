-- Rex config, migrated from zellij, Ghostty, kitty and WezTerm.
--
-- zellij (~/.config/zellij/config.kdl, clear-defaults=true, default_mode "locked"):
-- zellij's locked mode is Rex's base (no mode). zellij's normal mode is the
-- Rex mode "command", entered with ctrl+g. Bindings that end in
-- SwitchToMode "locked" return to the base through then_normal.

rex.action{
  name  = "then_normal",
  title = "Run an action and return to normal mode",
  args  = { action = "string", args = "object?" },
  run   = function(ctx, args)
    rex.client.queue(args.action, args.args or {})
    rex.client.queue("client.mode.exit_all")
  end,
}

local function enter(name)
  return { name = name }
end

-- Modes the user stays in
rex.mode("pane",    { exclusive = true })
rex.mode("tab",     { exclusive = true })
rex.mode("resize",  { exclusive = true })
rex.mode("move",    { exclusive = true })
rex.mode("scroll",  { exclusive = true })
rex.mode("session", { exclusive = true })

---------------------------------------------------------------------------
-- Base: zellij locked (config.kdl:6-8) and shared_among "normal" "locked" (135-161)
---------------------------------------------------------------------------
rex.bind("ctrl+g", "client.mode.enter", enter("command"))                                -- :7
rex.bind("alt+left",  "pane.focus", { direction = "left" })                              -- :136
rex.bind("alt+down",  "pane.focus", { direction = "down" })                              -- :137
rex.bind("alt+up",    "pane.focus", { direction = "up" })                                -- :138
rex.bind("alt+right", "pane.focus", { direction = "right" })                             -- :139
rex.bind("alt+1", "then_normal", { action = "client.tab.goto", args = { index = 1 } })   -- :142
rex.bind("alt+2", "then_normal", { action = "client.tab.goto", args = { index = 2 } })   -- :143
-- alt+3 disabled 2026-12-11: on a UK layout, # is right Option+3 (the Moonlander's
-- # key sends Right Option+3). Rex's Option key setting is "Left sends Alt", but
-- an alt+3 binding still catches right Option+3, so # never reaches the terminal.
-- Tried and failed (2026-12-11):
-- - A function binding sees the side (ev.consumed_mods is filled in for right
--   Option) and can let # through, but a key handler can't switch tabs: "a key
--   handler cannot queue client actions" (rex.invoke of then_normal does nothing).
-- - An action binding can switch tabs, but its ctx has no key event, so it can't
--   tell left Option from right.
-- Restore when Rex bindings respect "Left sends Alt". Tab 3: ctrl+g, t, 3.
-- rex.bind("alt+3", "then_normal", { action = "client.tab.goto", args = { index = 3 } })   -- :144
rex.bind("alt+4", "then_normal", { action = "client.tab.goto", args = { index = 4 } })   -- :145
rex.bind("alt+5", "then_normal", { action = "client.tab.goto", args = { index = 5 } })   -- :146
rex.bind("alt+6", "then_normal", { action = "client.tab.goto", args = { index = 6 } })   -- :147
rex.bind("alt+7", "then_normal", { action = "client.tab.goto", args = { index = 7 } })   -- :148
rex.bind("alt+8", "then_normal", { action = "client.tab.goto", args = { index = 8 } })   -- :149
rex.bind("alt+h", "pane.focus", { direction = "left" })                                  -- :154
rex.bind("alt+i", "client.tab.move", { direction = "backward" })                         -- :155
rex.bind("alt+j", "pane.focus", { direction = "down" })                                  -- :156
rex.bind("alt+k", "pane.focus", { direction = "up" })                                    -- :157
rex.bind("alt+l", "pane.focus", { direction = "right" })                                 -- :158
rex.bind("alt+n", "pane.split", { direction = "auto" })                                  -- :159
rex.bind("alt+o", "client.tab.move", { direction = "forward" })                          -- :160

---------------------------------------------------------------------------
-- command: zellij normal mode (shared blocks 162-189)
---------------------------------------------------------------------------
rex.bind("command/ctrl+g", "client.mode.exit_all")                                       -- :163
rex.bind("command/enter",  "client.mode.exit_all")                                       -- :167
rex.bind("command/esc",    "client.mode.exit_all")                                       -- :170
rex.bind("command/m", "client.mode.enter", enter("move"))                                -- :173
rex.bind("command/o", "client.mode.enter", enter("session"))                             -- :176
rex.bind("command/t", "client.mode.enter", enter("tab"))                                 -- :179
rex.bind("command/s", "client.mode.enter", enter("scroll"))                              -- :182
rex.bind("command/p", "client.mode.enter", enter("pane"))                                -- :185
rex.bind("command/r", "client.mode.enter", enter("resize"))                              -- :188

---------------------------------------------------------------------------
-- pane (config.kdl:9-29)
---------------------------------------------------------------------------
rex.bind("pane/left",  "pane.focus", { direction = "left" })                             -- :10
rex.bind("pane/down",  "pane.focus", { direction = "down" })                             -- :11
rex.bind("pane/up",    "pane.focus", { direction = "up" })                               -- :12
rex.bind("pane/right", "pane.focus", { direction = "right" })                            -- :13
rex.bind("pane/c", "then_normal", { action = "pane.rename" })                            -- :14
rex.bind("pane/d", "then_normal", { action = "pane.split", args = { direction = "down" } })  -- :15
rex.bind("pane/f", "then_normal", { action = "pane.zoom" })                              -- :17
rex.bind("pane/h", "pane.focus", { direction = "left" })                                 -- :18
rex.bind("pane/j", "pane.focus", { direction = "down" })                                 -- :19
rex.bind("pane/k", "pane.focus", { direction = "up" })                                   -- :20
rex.bind("pane/l", "pane.focus", { direction = "right" })                                -- :21
rex.bind("pane/n", "then_normal", { action = "pane.split", args = { direction = "auto" } })  -- :22
rex.bind("pane/p", "client.mode.enter", enter("command"))                                -- :23
rex.bind("pane/r", "then_normal", { action = "pane.split", args = { direction = "right" } }) -- :24
rex.bind("pane/x", "then_normal", { action = "pane.close" })                             -- :26
rex.bind("pane/tab", "pane.focus_next")                                                  -- :28
rex.bind("pane/ctrl+g", "client.mode.exit_all")                                          -- :163
rex.bind("pane/enter",  "client.mode.exit_all")                                          -- :167
rex.bind("pane/esc",    "client.mode.exit_all")                                          -- :170
rex.bind("pane/m", "client.mode.enter", enter("move"))                                   -- :173
rex.bind("pane/o", "client.mode.enter", enter("session"))                                -- :176
rex.bind("pane/t", "client.mode.enter", enter("tab"))                                    -- :179
rex.bind("pane/s", "client.mode.enter", enter("scroll"))                                 -- :182

---------------------------------------------------------------------------
-- tab (config.kdl:30-57)
---------------------------------------------------------------------------
rex.bind("tab/left",  "client.tab.previous")                                             -- :31
rex.bind("tab/down",  "client.tab.next")                                                 -- :32
rex.bind("tab/up",    "client.tab.previous")                                             -- :33
rex.bind("tab/right", "client.tab.next")                                                 -- :34
rex.bind("tab/1", "then_normal", { action = "client.tab.goto", args = { index = 1 } })   -- :35
rex.bind("tab/2", "then_normal", { action = "client.tab.goto", args = { index = 2 } })   -- :36
rex.bind("tab/3", "then_normal", { action = "client.tab.goto", args = { index = 3 } })   -- :37
rex.bind("tab/4", "then_normal", { action = "client.tab.goto", args = { index = 4 } })   -- :38
rex.bind("tab/5", "then_normal", { action = "client.tab.goto", args = { index = 5 } })   -- :39
rex.bind("tab/6", "then_normal", { action = "client.tab.goto", args = { index = 6 } })   -- :40
rex.bind("tab/7", "then_normal", { action = "client.tab.goto", args = { index = 7 } })   -- :41
rex.bind("tab/8", "then_normal", { action = "client.tab.goto", args = { index = 8 } })   -- :42
rex.bind("tab/9", "then_normal", { action = "client.tab.goto", args = { index = 9 } })   -- :43
rex.bind("tab/b", "then_normal", { action = "pane.move_to_new_tab" })                    -- :46
rex.bind("tab/h", "client.tab.previous")                                                 -- :47
rex.bind("tab/j", "client.tab.next")                                                     -- :48
rex.bind("tab/k", "client.tab.previous")                                                 -- :49
rex.bind("tab/l", "client.tab.next")                                                     -- :50
rex.bind("tab/n", "then_normal", { action = "client.tab.new" })                          -- :51
rex.bind("tab/r", "then_normal", { action = "client.tab.rename" })                       -- :52
rex.bind("tab/t", "client.mode.enter", enter("command"))                                 -- :54
rex.bind("tab/x", "then_normal", { action = "client.tab.close" })                        -- :55
rex.bind("tab/ctrl+g", "client.mode.exit_all")                                           -- :163
rex.bind("tab/enter",  "client.mode.exit_all")                                           -- :167
rex.bind("tab/esc",    "client.mode.exit_all")                                           -- :170
rex.bind("tab/m", "client.mode.enter", enter("move"))                                    -- :173
rex.bind("tab/o", "client.mode.enter", enter("session"))                                 -- :176
rex.bind("tab/p", "client.mode.enter", enter("pane"))                                    -- :185

---------------------------------------------------------------------------
-- resize (config.kdl:58-75)
---------------------------------------------------------------------------
rex.bind("resize/left",  "pane.resize", { direction = "left" })                          -- :59
rex.bind("resize/down",  "pane.resize", { direction = "down" })                          -- :60
rex.bind("resize/up",    "pane.resize", { direction = "up" })                            -- :61
rex.bind("resize/right", "pane.resize", { direction = "right" })                         -- :62
rex.bind("resize/h", "pane.resize", { direction = "left" })                              -- :70
rex.bind("resize/j", "pane.resize", { direction = "down" })                              -- :71
rex.bind("resize/k", "pane.resize", { direction = "up" })                                -- :72
rex.bind("resize/l", "pane.resize", { direction = "right" })                             -- :73
rex.bind("resize/r", "client.mode.enter", enter("command"))                              -- :74
rex.bind("resize/ctrl+g", "client.mode.exit_all")                                        -- :163
rex.bind("resize/enter",  "client.mode.exit_all")                                        -- :167
rex.bind("resize/esc",    "client.mode.exit_all")                                        -- :170
rex.bind("resize/m", "client.mode.enter", enter("move"))                                 -- :173
rex.bind("resize/o", "client.mode.enter", enter("session"))                              -- :176
rex.bind("resize/t", "client.mode.enter", enter("tab"))                                  -- :179
rex.bind("resize/s", "client.mode.enter", enter("scroll"))                               -- :182
rex.bind("resize/p", "client.mode.enter", enter("pane"))                                 -- :185

---------------------------------------------------------------------------
-- move (config.kdl:76-89)
---------------------------------------------------------------------------
rex.bind("move/left",  "pane.move", { direction = "left" })                              -- :77
rex.bind("move/down",  "pane.move", { direction = "down" })                              -- :78
rex.bind("move/up",    "pane.move", { direction = "up" })                                -- :79
rex.bind("move/right", "pane.move", { direction = "right" })                             -- :80
rex.bind("move/h", "pane.move", { direction = "left" })                                  -- :81
rex.bind("move/j", "pane.move", { direction = "down" })                                  -- :82
rex.bind("move/k", "pane.move", { direction = "up" })                                    -- :83
rex.bind("move/l", "pane.move", { direction = "right" })                                 -- :84
rex.bind("move/m", "client.mode.enter", enter("command"))                                -- :85
rex.bind("move/ctrl+g", "client.mode.exit_all")                                          -- :163
rex.bind("move/enter",  "client.mode.exit_all")                                          -- :167
rex.bind("move/esc",    "client.mode.exit_all")                                          -- :170
rex.bind("move/o", "client.mode.enter", enter("session"))                                -- :176
rex.bind("move/t", "client.mode.enter", enter("tab"))                                    -- :179
rex.bind("move/s", "client.mode.enter", enter("scroll"))                                 -- :182
rex.bind("move/r", "client.mode.enter", enter("resize"))                                 -- :188

---------------------------------------------------------------------------
-- scroll (config.kdl:90-102, shared_among "scroll" "search" 190-206)
---------------------------------------------------------------------------
rex.bind("scroll/alt+left",  "then_normal", { action = "pane.focus", args = { direction = "left" } })   -- :91
rex.bind("scroll/alt+down",  "then_normal", { action = "pane.focus", args = { direction = "down" } })   -- :92
rex.bind("scroll/alt+up",    "then_normal", { action = "pane.focus", args = { direction = "up" } })     -- :93
rex.bind("scroll/alt+right", "then_normal", { action = "pane.focus", args = { direction = "right" } })  -- :94
rex.bind("scroll/alt+h", "then_normal", { action = "pane.focus", args = { direction = "left" } })       -- :97
rex.bind("scroll/alt+j", "then_normal", { action = "pane.focus", args = { direction = "down" } })       -- :98
rex.bind("scroll/alt+k", "then_normal", { action = "pane.focus", args = { direction = "up" } })         -- :99
rex.bind("scroll/alt+l", "then_normal", { action = "pane.focus", args = { direction = "right" } })      -- :100
rex.bind("scroll/s", "client.mode.enter", enter("command"))                              -- :101
rex.bind("scroll/ctrl+g", "client.mode.exit_all")                                        -- :163
rex.bind("scroll/enter",  "client.mode.exit_all")                                        -- :167
rex.bind("scroll/esc",    "client.mode.exit_all")                                        -- :170
rex.bind("scroll/m", "client.mode.enter", enter("move"))                                 -- :173
rex.bind("scroll/o", "client.mode.enter", enter("session"))                              -- :176
rex.bind("scroll/p", "client.mode.enter", enter("pane"))                                 -- :185
rex.bind("scroll/r", "client.mode.enter", enter("resize"))                               -- :188
rex.bind("scroll/pagedown", "client.scroll.page_down")                                   -- :191
rex.bind("scroll/pageup",   "client.scroll.page_up")                                     -- :192
rex.bind("scroll/left",     "client.scroll.page_up")                                     -- :193
rex.bind("scroll/down",     "client.scroll.lines", { count = 1 })                        -- :194
rex.bind("scroll/up",       "client.scroll.lines", { count = -1 })                       -- :195
rex.bind("scroll/right",    "client.scroll.page_down")                                   -- :196
rex.bind("scroll/ctrl+b",   "client.scroll.page_up")                                     -- :197
rex.bind("scroll/ctrl+c",   "then_normal", { action = "client.scroll.bottom" })          -- :198
rex.bind("scroll/d",        "client.scroll.pages", { count = 0.5 })                      -- :199
rex.bind("scroll/ctrl+f",   "client.scroll.page_down")                                   -- :200
rex.bind("scroll/h",        "client.scroll.page_up")                                     -- :201
rex.bind("scroll/j",        "client.scroll.lines", { count = 1 })                        -- :202
rex.bind("scroll/k",        "client.scroll.lines", { count = -1 })                       -- :203
rex.bind("scroll/l",        "client.scroll.page_down")                                   -- :204
rex.bind("scroll/u",        "client.scroll.pages", { count = -0.5 })                     -- :205

---------------------------------------------------------------------------
-- session (config.kdl:110-134)
---------------------------------------------------------------------------
rex.bind("session/o", "client.mode.enter", enter("command"))                             -- :119
rex.bind("session/ctrl+g", "client.mode.exit_all")                                       -- :163
rex.bind("session/enter",  "client.mode.exit_all")                                       -- :167
rex.bind("session/esc",    "client.mode.exit_all")                                       -- :170
rex.bind("session/m", "client.mode.enter", enter("move"))                                -- :173
rex.bind("session/t", "client.mode.enter", enter("tab"))                                 -- :179
rex.bind("session/s", "client.mode.enter", enter("scroll"))                              -- :182
rex.bind("session/r", "client.mode.enter", enter("resize"))                              -- :188
