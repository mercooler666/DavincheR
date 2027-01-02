-- SpeedFX engine. Runs under fuscript with a REQ table set by bridge.js.
local REMAP, MOTION, GLITCH, FLASH = "SpeedFX_Remap", "SpeedFX_Motion", "SpeedFX_Glitch", "SpeedFX_Flash"

local WINDOWS = package.config:sub(1, 1) == "\\"
local TEMP = os.getenv("TEMP") or os.getenv("TMPDIR") or "/tmp"
local function native(path) return WINDOWS and (path:gsub("/", "\\")) or path end

local function need(v, msg)
    if not v then error(msg, 0) end
    return v
end

local resolve = need(Resolve(), "Cannot connect to DaVinci Resolve")
local project = need(resolve:GetProjectManager():GetCurrentProject(), "Open a project first")
local timeline, item -- set per action

local function getComp(create)
    need(item:GetFusionCompCount() <= 1, "This clip has several Fusion comps: DavincheR leaves it untouched")
    if item:GetFusionCompCount() > 0 then return need(item:GetFusionCompByIndex(1), "Cannot open the Fusion comp") end
    if create then return need(item:AddFusionComp(), "Cannot create a Fusion comp") end
end

-- Nodes added through the API show up in the comp but Resolve neither renders nor saves them.
-- Exporting the comp and importing it again makes them stick.
local commits = 0
local function commit()
    if item:GetFusionCompCount() == 0 then return end
    commits = commits + 1
    local file = TEMP:gsub("[/\\]$", "") .. (WINDOWS and "\\" or "/") .. "speedfx_" .. os.time() .. "_" .. commits .. ".comp"
    need(item:ExportFusionComp(file, 1), "Cannot save the Fusion comp")
    local imported = item:ImportFusionComp(file)
    os.remove(file)
    need(imported, "Cannot reload the Fusion comp")
    need(item:GetFusionCompCount() == 1, "The clip has more than one Fusion comp")
end

local function sourceOf(tool)
    local input = need(tool:FindMainInput(1), "Node has no input")
    local output = need(input:GetConnectedOutput(), "Node is not connected")
    return output:GetTool()
end

-- Order of our nodes in the chain; each feeds the next one that exists, the last feeds MediaOut1.
local CHAIN = { "SpeedFX_Speed", "SpeedFX_Ink", "SpeedFX_Glow", "SpeedFX_Denoise", REMAP, "SpeedFX_Deflicker", "SpeedFX_Deblur", "SpeedFX_Blur", "SpeedFX_DoF", MOTION, GLITCH, FLASH,
    "SpeedFX_Upscale", "SpeedFX_Sharpen", "SpeedFX_VHS" }

local function consumerOf(comp, name)
    local found = false
    for _, other in ipairs(CHAIN) do
        if found and comp:FindTool(other) then return comp:FindTool(other) end
        if other == name then found = true end
    end
    return need(comp:FindTool("MediaOut1"), "MediaOut1 not found")
end

-- The glitch is several nodes; its last one is GLITCH, the first takes the incoming picture.
local GLITCH_PARTS = { "SpeedFX_GlitchR", "SpeedFX_GlitchRPath", "SpeedFX_GlitchB", "SpeedFX_GlitchBPath", "SpeedFX_GlitchRed",
    "SpeedFX_GlitchPath", "SpeedFX_GlitchJitter" }

-- Connects node to the consumer's picture input, which is not called "Input" on every effect.
local function feed(consumer, node)
    consumer:ConnectInput(need(consumer:FindMainInput(1), "Node has no input"):GetAttrs().INPS_ID, node)
end

-- Takes our node out of the chain and reconnects its neighbours.
local function remove(comp, name)
    local node = comp:FindTool(name)
    if not node then return false end
    local first = name == GLITCH and comp:FindTool("SpeedFX_GlitchJitter") or node
    local source = first:FindMainInput(1):GetConnectedOutput():GetTool()
    local taken = false
    for _, input in pairs(node:FindMainOutput(1):GetConnectedInputs() or {}) do
        input:GetTool():ConnectInput(input:GetAttrs().INPS_ID, source)
        taken = true
    end
    if not taken then feed(consumerOf(comp, name), source) end
    node:Delete()
    if name == GLITCH then
        for _, part in ipairs(GLITCH_PARTS) do
            local tool = comp:FindTool(part)
            if tool then tool:Delete() end
        end
    end
    return true
end

local function insertBefore(comp, consumer, kind, name)
    local source = sourceOf(consumer)
    local node = need(comp:AddTool(kind, -32768, -32768), "Cannot create " .. kind)
    node:SetAttrs({ TOOLS_Name = name })
    node:ConnectInput("Input", source)
    feed(consumer, node)
    return node
end

local function range(comp)
    local a = comp:GetAttrs()
    local s, e = a.COMPN_RenderStart, a.COMPN_RenderEnd
    need(s and e and e - s >= 2, "The clip is too short")
    return s, e
end

local function timecodeToFrame(tc, fps)
    local h, m, s, f = tc:match("(%d+)[:;](%d+)[:;](%d+)[:;](%d+)")
    local base = math.floor(fps + 0.5)
    return (tonumber(h) * 3600 + tonumber(m) * 60 + tonumber(s)) * base + tonumber(f)
end

local actions = {}
local baseClip, removeRamp -- defined with the native ramp below

function actions.remap()
    local comp = getComp(true)
    local s, e = range(comp)
    local n = math.floor(e - s + 0.5)
    local table_ = REQ.positions
    local function position(t)
        local x = t * (#table_ - 1)
        local i = math.min(math.floor(x), #table_ - 2)
        return table_[i + 1] + (table_[i + 2] - table_[i + 1]) * (x - i)
    end
    comp:Lock()
    comp:StartUndo("SpeedFX Remap")
    local ok, err = pcall(function()
        remove(comp, REMAP)
        local node = insertBefore(comp, consumerOf(comp, REMAP), "TimeStretcher", REMAP)
        node:SetInput("InterpolateBetweenFrames", REQ.smooth and 1 or 0)
        node:AddModifier("SourceTime", "BezierSpline")
        -- At most ~600 keys, so long clips do not time out.
        local step = math.max(1, math.ceil(n / 600))
        for i = 0, n - 1, step do node:SetInput("SourceTime", s + position(i / n) * n, s + i) end
        node:SetInput("SourceTime", s + n, s + n)
        -- A transition reads frames outside the clip: keep moving there instead of freezing.
        local pad = 120
        node:SetInput("SourceTime", s - pad * (position(1 / n) * n), s - pad)
        node:SetInput("SourceTime", s + n + pad * (n - position((n - 1) / n) * n), s + n + pad)
        local mid = math.floor(n / 2 / step) * step
        local got = node:GetInput("SourceTime", s + mid)
        need(got and math.abs(got - (s + position(mid / n) * n)) < 0.5, "Curve keyframes were not written")
    end)
    if not ok then remove(comp, REMAP) end
    comp:EndUndo(true)
    comp:Unlock()
    if not ok then error(err, 0) end
    if REQ.action == "remap" then commit() end
    return "Speed curve applied (" .. (n + 1) .. " frames)"
end

-- Smooth pseudo-random wobble in -1..1.
local function noise(t, seed)
    return (math.sin(t * 2.3 + seed) + math.sin(t * 3.7 + seed * 2.1) * 0.6) / 1.6
end

-- Each effect returns size, dx, dy, angle. t: 0..1 from the start point, sec: seconds from it,
-- beat: seconds since the last beat, k: intensity.
local effects = {
    zoomIn    = function(t, sec, beat, k) return 1 + 0.35 * k * t * t * (3 - 2 * t), 0, 0, 0 end,
    zoomOut   = function(t, sec, beat, k) return 1 + 0.35 * k * (1 - t * t * (3 - 2 * t)), 0, 0, 0 end,
    punchIn   = function(t, sec, beat, k) return 1 + 0.45 * k * math.exp(-sec * 9), 0, 0, 0 end,
    punchHold = function(t, sec, beat, k) return 1 + 0.3 * k * (1 - math.exp(-sec * 18)), 0, 0, 0 end,
    beatZoom  = function(t, sec, beat, k) return 1 + 0.2 * k * math.exp(-beat * 10), 0, 0, 0 end,
    shake     = function(t, sec, beat, k)
        return 1 + 0.08 * k, 0.018 * k * noise(sec * 22, 1), 0.018 * k * noise(sec * 25, 4), 1.2 * k * noise(sec * 18, 7)
    end,
    impact    = function(t, sec, beat, k)
        local d = math.exp(-sec * 6)
        return 1 + 0.4 * k * d, 0.04 * k * d * noise(sec * 45, 2), 0.04 * k * d * noise(sec * 51, 5), 4 * k * d * noise(sec * 33, 8)
    end,
    beatShake = function(t, sec, beat, k)
        local d = math.exp(-beat * 9)
        return 1 + 0.18 * k * d, 0.025 * k * d * noise(sec * 45, 2), 0.025 * k * d * noise(sec * 51, 5), 2 * k * d * noise(sec * 33, 8)
    end,
    swing     = function(t, sec, beat, k) return 1 + 0.18 * k, 0, 0, 5 * k * math.sin(sec * math.pi * 1.5) end,
}

-- hits: seconds from the clip start, ascending; without them "beat" follows REQ.bpm.
function actions.motion(hits)
    local effect = need(effects[REQ.effect], "Unknown effect")
    local comp = getComp(true)
    local s, e = range(comp)
    local n = math.floor(e - s + 0.5)
    need(n <= 3600, "Clip is too long for this effect: cut it first (max 3600 frames)")
    local fps = tonumber(timeline:GetSetting("timelineFrameRate"))
    local duration = item:GetDuration()
    local offset = 0
    if REQ.fromPlayhead then
        offset = timecodeToFrame(timeline:GetCurrentTimecode(), fps) - item:GetStart()
        offset = math.max(0, math.min(n - 1, math.floor(offset / duration * n + 0.5)))
    end
    local secPerFrame = duration / n / fps
    local period = 60 / (REQ.bpm or 120)
    comp:Lock()
    comp:StartUndo("SpeedFX Motion")
    local ok, err = pcall(function()
        remove(comp, MOTION)
        local node = insertBefore(comp, consumerOf(comp, MOTION), "Transform", MOTION)
        node:SetInput("Edges", 3)
        node:SetInput("MotionBlur", 1)
        node:SetInput("Quality", 4)
        node:SetInput("ShutterAngle", 180)
        node:AddModifier("Size", "BezierSpline")
        node:AddModifier("Angle", "BezierSpline")
        node:AddModifier("Center", "XYPath")
        for i = 0, n do
            local size, dx, dy, angle = 1, 0, 0, 0
            if i >= offset then
                local sec = (i - offset) * secPerFrame
                local t = (i - offset) / math.max(1, n - offset)
                local beat = sec % period
                if hits then
                    beat = 1e9 -- nothing moves before the first hit
                    for _, h in ipairs(hits) do if h <= sec + 1e-6 then beat = math.max(0, sec - h) end end
                end
                local rate = REQ.anim or 1
                size, dx, dy, angle = effect(t, sec * rate, beat * rate, REQ.intensity)
            end
            node:SetInput("Size", size, s + i)
            node:SetInput("Angle", angle, s + i)
            node:SetInput("Center", { 0.5 + dx, 0.5 + dy }, s + i)
        end
    end)
    if not ok then remove(comp, MOTION) end
    comp:EndUndo(true)
    comp:Unlock()
    if not ok then error(err, 0) end
    if REQ.action == "motion" then commit() end
    return "Effect applied"
end

-- A short bright hit at the start of the clip.
local function flash(comp, frames)
    local s, e = range(comp)
    remove(comp, FLASH)
    local node = insertBefore(comp, consumerOf(comp, FLASH), "BrightnessContrast", FLASH)
    node:AddModifier("Gain", "BezierSpline")
    for i = 0, frames do
        node:SetInput("Gain", 1 + 1.8 * (1 - i / frames) ^ 2, s + i)
    end
    node:SetInput("Gain", 1, s + frames + 1)
    need(node:GetInput("Gain", s) > 1.5, "Flash keyframes were not written")
end

-- The graphic look of the Symbiote edit: calm grey, or black / red / white ink, optionally only on the nearest subject,
-- which Resolve's depth map finds by itself. The rest of the frame stays transparent, with a white rim around the subject.
local function ink(comp, shot)
    -- A Custom Tool's picture input is "Image1", so insertBefore (which connects "Input") does not fit.
    local consumer = consumerOf(comp, "SpeedFX_Ink")
    local source = sourceOf(consumer)
    local node = need(comp:AddTool("Custom", -32768, -32768), "Cannot create the ink node")
    node:SetAttrs({ TOOLS_Name = "SpeedFX_Ink" })
    node:ConnectInput("Image1", source)
    feed(consumer, node)
    local function set(name, value) node:SetInput(name, value) end
    if shot.style == "calm" then
        set("Intermediate1", "(0.299*r1+0.587*g1+0.114*b1-0.5)*1.1+0.54")
        for _, channel in ipairs({ "Red", "Green", "Blue" }) do set(channel .. "Expression", "i1") end
        set("AlphaExpression", "1")
        return
    end
    set("NumberIn1", shot.lo)
    set("NumberIn2", shot.hi)
    set("Intermediate1", "0.299*r1+0.587*g1+0.114*b1+rand(-0.04,0.04)")
    local function tone(dark, red, light)
        return "if(i1<n1," .. dark .. ",if(i1<n2," .. red .. "," .. light .. "))"
    end
    local r, g, b = tone(0.02, 0.72, 0.95), tone(0.01, 0.03, 0.93), tone(0.02, 0.06, 0.92)
    if shot.style == "card" or (shot.style == "cut" and shot.alpha) then
        -- The matte: the footage's own alpha if it has one, else Resolve's depth map, else the whole frame.
        local matte = "1"
        if shot.alpha then matte = "a1"
        elseif shot.cut then
            local depth = need(comp:AddTool("ofx.com.blackmagicdesign.resolvefx.DepthMap", -32768, -32768), "This Resolve has no Depth Map")
            depth:ConnectInput("Source", source)
            node:ConnectInput("Image2", depth)
            set("NumberIn3", REQ.cutAt or 0.2)
            set("NumberIn4", (REQ.cutAt or 0.2) + (REQ.soft or 0.12))
            matte = "min(1,max(0,(r2-n3)/(n4-n3)))"
        end
        set("Intermediate2", matte)
        -- Black and white halftone: the share of white in each cell follows the brightness. sin() counts degrees here.
        -- x and y run over the source picture, which is scaled up until it fills the frame.
        local scale = math.max(REQ.width / shot.w, REQ.height / shot.h)
        set("NumberIn5", 360 * shot.w * scale / REQ.dot)
        set("NumberIn6", 360 * shot.h * scale / REQ.dot)
        set("Intermediate3", "if((i1-n1)/(n2-n1)>sin(x*n5)*sin(y*n6)*0.5+0.5,0.97,0.015)")
        -- The picture fades out where the card's text stands (the card is shifted right, or up in a tall frame).
        local fade = "1"
        if shot.style == "card" and REQ.clear then
            fade = REQ.height > REQ.width and "min(1,max(0,(y-0.1)/0.16))" or "min(1,max(0,(x-0.14)/0.24))"
        end
        set("Intermediate4", fade)
        for _, channel in ipairs({ "Red", "Green", "Blue" }) do set(channel .. "Expression", "if(i2<0.5,i3*0.14,i3*i2)*i4") end
        set("AlphaExpression", "if(i2<0.5," .. (shot.alpha and "0" or tostring(REQ.outside or 0.16)) .. ",i2)*i4")
        return
    end
    if shot.style ~= "cut" then
        set("RedExpression", r) set("GreenExpression", g) set("BlueExpression", b) set("AlphaExpression", "1")
        return
    end
    local depth = need(comp:AddTool("ofx.com.blackmagicdesign.resolvefx.DepthMap", -32768, -32768), "This Resolve has no Depth Map")
    depth:ConnectInput("Source", source)
    node:ConnectInput("Image2", depth)
    -- The map is dark far away and bright close by.
    set("NumberIn3", REQ.cutAt or 0.2)
    set("NumberIn4", (REQ.cutAt or 0.2) + (REQ.soft or 0.12))
    set("Intermediate2", "min(1,max(0,(r2-n3)/(n4-n3)))")
    set("Intermediate3", "min(1,max(0,(max(max(getr2b(x-0.004,y),getr2b(x+0.004,y)),max(getr2b(x,y-0.007),getr2b(x,y+0.007)))-n3)/(n4-n3)))")
    -- Behind the subject a faint red print of the footage stays, so a shot with nothing close is never empty.
    local function outside(rim, dark, mid, light)
        return "if(i2<0.5,if(i3>0.5," .. rim .. ",if(i1<n1," .. dark .. ",if(i1<n2," .. mid .. "," .. light .. "))),"
    end
    set("RedExpression", outside(0.95, 0, 0.12, 0.3) .. r .. ")")
    set("GreenExpression", outside(0.93, 0, 0, 0.015) .. g .. ")")
    set("BlueExpression", outside(0.92, 0, 0.008, 0.03) .. b .. ")")
    set("AlphaExpression", "if(i2<0.5,if(i3>0.5,1," .. math.min(1, (REQ.outside or 0.16) * 2.5) .. "),1)")
end

-- Resolve counts Pan and Tilt in the clip's own fitted picture, not in timeline pixels. x, y are the wanted shift on screen.
local function move(clip, media, x, y)
    local w, h = tostring(media:GetClipProperty("Resolution")):match("(%d+)x(%d+)")
    if not w then return end
    local fit = math.min(REQ.width / w, REQ.height / h)
    clip:SetProperty("Pan", x * REQ.width / (w * fit))
    clip:SetProperty("Tilt", y * REQ.height / (h * fit))
end

-- Slow motion inside the clip. Faster than 100% would run out of frames and freeze, so it is not offered.
local function slow(comp, speed)
    local node = insertBefore(comp, consumerOf(comp, "SpeedFX_Speed"), "TimeSpeed", "SpeedFX_Speed")
    node:SetInput("Speed", speed)
end

local function softGlow(comp, gain, radius)
    local node = insertBefore(comp, consumerOf(comp, "SpeedFX_Glow"), "SoftGlow", "SpeedFX_Glow")
    node:SetInput("Threshold", 0.35)
    node:SetInput("Gain", gain)
    node:SetInput("XGlowSize", radius or 18)
end

-- Jitter and red/blue split over the first frames of the clip.
local function glitch(comp, frames)
    local s = range(comp)
    remove(comp, GLITCH)
    local consumer = consumerOf(comp, GLITCH)
    local source = sourceOf(consumer)
    local function add(kind, name, input)
        local node = need(comp:AddTool(kind, -32768, -32768), "Cannot create " .. kind)
        node:SetAttrs({ TOOLS_Name = name })
        if input then node:ConnectInput("Input", input) end
        return node
    end
    local jitter = add("Transform", "SpeedFX_GlitchJitter", source)
    local red = add("Transform", "SpeedFX_GlitchR", jitter)
    local blue = add("Transform", "SpeedFX_GlitchB", jitter)
    for _, node in ipairs({ jitter, red, blue }) do
        node:SetInput("Edges", 3)
        node:AddModifier("Center", "XYPath")
    end
    for i = 0, frames + 1 do
        local k = i <= frames and (1 - i / (frames + 1)) or 0
        -- Jumps every second frame, so it reads as a digital error and not as a shake.
        local step = math.floor(i / 2)
        jitter:SetInput("Center", { 0.5 + 0.05 * k * noise(step * 2.9, 3), 0.5 }, s + i)
        local split = 0.035 * k * (step % 2 == 0 and 1 or -0.6)
        red:SetInput("Center", { 0.5 + split, 0.5 }, s + i)
        blue:SetInput("Center", { 0.5 - split, 0.5 }, s + i)
    end
    -- ChannelBoolean: 0 takes red from the foreground, 2 blue from the foreground, 4 keeps.
    local function channels(name, background, foreground, r, b)
        local node = add("ChannelBoolean", name)
        node:ConnectInput("Background", background)
        node:ConnectInput("Foreground", foreground)
        node:SetInput("ToRed", r); node:SetInput("ToGreen", 4); node:SetInput("ToBlue", b); node:SetInput("ToAlpha", 4)
        return node
    end
    local first = channels("SpeedFX_GlitchRed", jitter, red, 0, 4)
    local last = channels(GLITCH, first, blue, 4, 2)
    feed(consumer, last)
end

function actions.reset()
    local comp = getComp(false)
    local removed = false
    if comp then
        comp:Lock()
        if REQ.target == "remap" then
            removed = remove(comp, REMAP)
        else
            for _, name in ipairs({ MOTION, GLITCH, FLASH }) do removed = remove(comp, name) or removed end
        end
        comp:Unlock()
    end
    if removed then commit() end
    return removed and "Removed" or "Nothing to remove on this clip"
end

function actions.transition()
    need(item:AddTransition({ type = REQ.name, category = "fusion", position = REQ.edge,
        alignment = "center", duration = REQ.duration }),
        "Resolve could not add the transition (both clips need spare frames at the cut)")
    return "Added " .. REQ.name
end

-- Effects of the Motion Blur, Depth and Enhancer tabs: one node per stage.
local RFX, RV = "ofx.com.blackmagicdesign.resolvefx.", "ofx.com.revisionfx."
local FX = {
    rsmbpro = { "SpeedFX_Blur", RV .. "RSMB", "Source" },
    rsmb = { "SpeedFX_Blur", RV .. "RSMB_Regular", "Source" },
    resolveblur = { "SpeedFX_Blur", RFX .. "MotionBlur", "Source" },
    cinefocus = { "SpeedFX_DoF", RFX .. "CineFocus", "Source" },
    denoise = { "SpeedFX_Denoise", RFX .. "NoiseReduction", "Source" },
    deflicker = { "SpeedFX_Deflicker", RFX .. "Deflicker", "Source" },
    rezup = { "SpeedFX_Upscale", RV .. "REZupEnhance", "Source" },
    deblur = { "SpeedFX_Deblur", RFX .. "MotionDeblur", "Source" },
    ultrasharpen = { "SpeedFX_Sharpen", RFX .. "UltraSharpen", "Source" },
    vhs = { "SpeedFX_VHS", RFX .. "AnalogDamage", "Source" },
}

local function onTrack(all)
    if not all then
        -- On a native ramp the effect belongs to all its pieces, not only the one under the playhead.
        local track = item:GetTrackTypeAndIndex()[2]
        local function ramp(t) return (timeline:GetTrackName("video", t) or ""):sub(1, 12) == "SpeedFX Ramp" end
        if ramp(track) then
            for below = track - 1, 1, -1 do
                for _, base in ipairs(not ramp(below) and timeline:GetItemListInTrack("video", below) or {}) do
                    if base:GetStart() <= item:GetStart() and item:GetStart() < base:GetEnd() then
                        local parts = {}
                        for _, part in ipairs(timeline:GetItemListInTrack("video", track)) do
                            if part:GetStart() >= base:GetStart() and part:GetStart() < base:GetEnd() then parts[#parts + 1] = part end
                        end
                        return parts
                    end
                end
            end
        end
        return { item }
    end
    local list = {}
    for track = 1, timeline:GetTrackCount("video") do
        for _, clip in ipairs(timeline:GetItemListInTrack("video", track) or {}) do
            if clip:GetMediaPoolItem() then list[#list + 1] = clip end
        end
    end
    return list
end

local function setFx(kind, inputs)
    local stage, tool, port = table.unpack(FX[kind])
    local comp = getComp(true)
    comp:Lock()
    comp:StartUndo("SpeedFX " .. kind)
    local ok, err = pcall(function()
        remove(comp, stage)
        local consumer = consumerOf(comp, stage)
        local source = sourceOf(consumer)
        local node = need(comp:AddTool(tool, -32768, -32768), "This effect is not installed: " .. kind)
        node:SetAttrs({ TOOLS_Name = stage })
        node:ConnectInput(port, source)
        for key, value in pairs(inputs or {}) do node:SetInput(key, value) end
        feed(consumer, node)
    end)
    comp:EndUndo(true)
    comp:Unlock()
    if not ok then error(err, 0) end
    commit()
end

function actions.fx()
    need(FX[REQ.kind], "Unknown effect")
    local list, failed, last = onTrack(REQ.all), 0, nil
    for k, clip in ipairs(list) do
        item = clip
        if #list > 1 then print("SPEEDFX_PROGRESS|Clip " .. k .. "/" .. #list); io.stdout:flush() end
        local ok, err = pcall(setFx, REQ.kind, REQ.inputs)
        if not ok then failed, last = failed + 1, err end
    end
    need(failed < #list, last or "No clips")
    return "Applied to " .. (#list - failed) .. " clip(s)" .. (failed > 0 and (", " .. failed .. " failed: " .. tostring(last)) or "")
end

local function removeFx(kind, clips)
    local count = 0
    for _, clip in ipairs(clips) do
        item = clip
        if clip:GetFusionCompCount() == 1 then
            local comp = getComp(false)
            comp:Lock()
            local removed = remove(comp, FX[kind][1])
            comp:Unlock()
            if removed then commit(); count = count + 1 end
        end
    end
    return count
end

function actions.fxRemove()
    need(FX[REQ.kind], "Unknown effect")
    local count = removeFx(REQ.kind, onTrack(REQ.all))
    return count > 0 and ("Removed from " .. count .. " clip(s)") or "Nothing to remove"
end

function actions.superscale()
    local n = 0
    for _, clip in ipairs(onTrack(REQ.all)) do
        local media = clip:GetMediaPoolItem()
        local ok
        if REQ.scale == "2e" then ok = media:SetClipProperty("Super Scale", 2, 0.5, 0.5)
        else ok = media:SetClipProperty("Super Scale", tonumber(REQ.scale)) end
        if ok then n = n + 1 end
    end
    need(n > 0, "Resolve refused Super Scale for this clip")
    return (REQ.scale == "1" and "Super Scale off" or "Super Scale set") .. " (it affects every use of the source file)"
end

-- ---- Native speed: works on the Edit page, no Fusion ----
local RAMP = "SpeedFX Ramp"

local function trackOf(clip)
    local info = clip:GetTrackTypeAndIndex()
    return info[2]
end

local function overlapping(track, from, to)
    local list = {}
    for _, clip in ipairs(timeline:GetItemListInTrack("video", track) or {}) do
        if clip:GetStart() < to and clip:GetEnd() > from then list[#list + 1] = clip end
    end
    return list
end

local function isRamp(track) return (timeline:GetTrackName("video", track) or ""):sub(1, #RAMP) == RAMP end

-- The clip being retimed: if the playhead is on a ramp made earlier, the clip underneath it.
function baseClip()
    if not isRamp(trackOf(item)) then return item end
    local at = timecodeToFrame(timeline:GetCurrentTimecode(), tonumber(timeline:GetSetting("timelineFrameRate")))
    for track = trackOf(item) - 1, 1, -1 do
        if not isRamp(track) then
            local found = overlapping(track, at, at + 1)[1]
            if found then return found end
        end
    end
    error("Cannot find the original clip under the ramp", 0)
end

local function tag(clip) return "sfx:" .. clip:GetUniqueId() end

function removeRamp(clip)
    local doomed, wanted = {}, tag(clip)
    for track = 1, timeline:GetTrackCount("video") do
        if isRamp(track) then
            for _, part in ipairs(timeline:GetItemListInTrack("video", track) or {}) do
                for _, marker in pairs(part:GetMarkers() or {}) do
                    if marker.customData == wanted then doomed[#doomed + 1] = part break end
                end
            end
        end
    end
    local compounds = {}
    for _, part in ipairs(doomed) do
        local media = part:GetMediaPoolItem()
        if media and (media:GetClipProperty("Clip Name") or ""):sub(1, #RAMP) == RAMP then compounds[#compounds + 1] = media end
    end
    if #doomed > 0 then
        need(timeline:DeleteClips(doomed, false), "Cannot remove the old ramp")
        clip:SetClipEnabled(true)
    end
    if #compounds > 0 then project:GetMediaPool():DeleteClips(compounds) end
    return #doomed
end

local function hasCurve(clip)
    if clip:GetFusionCompCount() == 0 then return false end
    local comp = clip:GetFusionCompByIndex(1)
    return comp ~= nil and comp:FindTool(REMAP) ~= nil
end

function actions.clipInfo()
    local clip = baseClip()
    local fps = tonumber(timeline:GetSetting("timelineFrameRate"))
    local speed = clip.GetSpeed and clip:GetSpeed()
    local name = (clip:GetName() or ""):gsub("[;\r\n]", " ")
    return table.concat({ clip:GetDuration(), fps, speed and speed.Percentage or 100, name, clip:GetUniqueId(),
        clip:GetStart(), timecodeToFrame(timeline:GetCurrentTimecode(), fps), hasCurve(clip) and 1 or 0 }, ";")
end

-- Where the playhead is, for the line on the speed graph.
function actions.playhead()
    local clip = baseClip()
    local fps = tonumber(timeline:GetSetting("timelineFrameRate"))
    return table.concat({ clip:GetUniqueId(), clip:GetStart(), clip:GetDuration(),
        timecodeToFrame(timeline:GetCurrentTimecode(), fps) }, ";")
end

-- The frame under the playhead as a picture, for the Neural Rendering preview.
function actions.frame()
    local hidden = {}
    for track = 1, timeline:GetTrackCount("video") do
        if timeline:GetTrackName("video", track) == "SpeedFX DLSS" and timeline:GetIsTrackEnabled("video", track) then
            timeline:SetTrackEnable("video", track, false)
            hidden[#hidden + 1] = track
        end
    end
    local ok = project:ExportCurrentFrameAsStill(REQ.path)
    for _, track in ipairs(hidden) do timeline:SetTrackEnable("video", track, true) end
    need(ok, "Cannot grab the frame: put the playhead on a clip")
    return REQ.path
end

function actions.seek()
    local base = math.floor(tonumber(timeline:GetSetting("timelineFrameRate")) + 0.5)
    local f = math.floor(REQ.frame)
    local s = math.floor(f / base)
    need(timeline:SetCurrentTimecode(string.format("%02d:%02d:%02d:%02d", math.floor(s / 3600), math.floor(s / 60) % 60,
        s % 60, f % base)), "Cannot move the playhead")
    return "ok"
end

function actions.ramp()
    local clip = baseClip()
    local media = need(clip:GetMediaPoolItem(), "Put the playhead on a media clip (not a title or generator)")
    local fps = tonumber(timeline:GetSetting("timelineFrameRate"))
    local ratio = (tonumber(media:GetClipProperty("FPS")) or fps) / fps
    local start, first = clip:GetStart(), clip:GetSourceStartFrame()
    need(clip:GetDuration() == REQ.duration, "The clip changed: press Apply again")
    local props = {}
    for _, key in ipairs({ "ZoomX", "ZoomY", "Pan", "Tilt", "RotationAngle", "FlipX", "FlipY" }) do props[key] = clip:GetProperty(key) end
    -- Appending moves the playhead to the end of what was added.
    local playhead = timeline:GetCurrentTimecode()
    removeRamp(clip)
    local total = 0
    for _, seg in ipairs(REQ.segments) do total = total + seg.len end
    -- The first ramp track with free space above the clip, else a new one.
    local track
    for t = trackOf(clip) + 1, timeline:GetTrackCount("video") do
        if isRamp(t) and #overlapping(t, start, start + total) == 0 then track = t break end
    end
    if not track then
        need(timeline:AddTrack("video"), "Cannot add a video track")
        track = timeline:GetTrackCount("video")
        timeline:SetTrackName("video", track, RAMP)
    end
    local at, made = start, {}
    for k, seg in ipairs(REQ.segments) do
        print("SPEEDFX_PROGRESS|Segment " .. k .. "/" .. #REQ.segments); io.stdout:flush()
        local from = first + math.floor(seg.src * ratio + 0.5)
        local added = project:GetMediaPool():AppendToTimeline({ { mediaPoolItem = media, startFrame = from,
            endFrame = from + math.floor(seg.len * ratio + 0.5), recordFrame = at, trackIndex = track, mediaType = 1 } })
        local part = added and added[1]
        if not part or not part:SetSpeed({ Percentage = seg.speed, RippleTimeline = false }) then
            if #made > 0 then timeline:DeleteClips(made, false) end
            if part then timeline:DeleteClips({ part }, false) end
            timeline:SetCurrentTimecode(playhead)
            error("Resolve could not build segment " .. k .. " (is the source long enough?)", 0)
        end
        for key, value in pairs(props) do if value ~= nil then part:SetProperty(key, value) end end
        if REQ.process > 1 then part:SetProperty("RetimeProcess", math.min(REQ.process, 3)) end
        if REQ.process == 4 then part:SetProperty("MotionEstimation", 6) end
        made[#made + 1] = part
        at = at + seg.len
    end
    local graded = clip:CopyGrades(made)
    clip:SetClipEnabled(false)
    -- One clip on the timeline instead of the pieces. Open it in the timeline to see them.
    local whole = timeline:CreateCompoundClip(made, { name = RAMP .. " " .. os.date("%d.%m %H:%M:%S") })
    for _, part in ipairs(whole and { whole } or made) do part:AddMarker(0, "Blue", "SpeedFX", "", 1, tag(clip)) end
    timeline:SetCurrentTimecode(playhead)
    local note = ""
    if total < clip:GetDuration() then
        note = string.format(". It is %.1f s shorter than the original, which is switched off: close the gap", (clip:GetDuration() - total) / fps)
    elseif total > clip:GetDuration() then
        note = string.format(". It runs %.1f s past the clip and covers what follows", (total - clip:GetDuration()) / fps)
    end
    if not graded then note = note .. ". The colour grade was not copied" end
    return "Ramp built on track V" .. track .. (whole and " as one clip" or (": " .. #made .. " pieces")) .. ", " .. string.format("%.1f", total / fps) .. " s" .. note
end

function actions.rampRemove()
    local n = removeRamp(baseClip())
    return n > 0 and "Ramp removed" or "No native ramp on this clip"
end

function actions.speed()
    need(item:SetSpeed({ Percentage = REQ.percent, RippleTimeline = REQ.ripple, PitchCorrection = REQ.pitch }),
        "Resolve refused this speed (without ripple the source may be too short)")
    if REQ.process > 1 then item:SetProperty("RetimeProcess", math.min(REQ.process, 3)) end
    if REQ.process == 4 then item:SetProperty("MotionEstimation", 6) end
    return "Speed " .. REQ.percent .. "%"
end

-- ---- PowerGrade from a reference ----
function actions.source()
    local media = need(item:GetMediaPoolItem(), "Put the playhead on a media clip")
    local fps = tonumber(timeline:GetSetting("timelineFrameRate"))
    local at = timecodeToFrame(timeline:GetCurrentTimecode(), fps) - item:GetStart()
    local sfps = tonumber(media:GetClipProperty("FPS")) or fps
    local first = item:GetSourceStartFrame()
    -- file; the playhead, the start and the end of the clip in seconds of that file
    return table.concat({ media:GetClipProperty("File Path"), (first + at * sfps / fps) / sfps, first / sfps,
        (first + item:GetDuration() * sfps / fps) / sfps }, ";")
end

function actions.grade()
    project:RefreshLUTList()
    local page, playhead = resolve:GetCurrentPage(), timeline:GetCurrentTimecode()
    resolve:OpenPage("color")
    bmd.wait(1)
    local version = "DavincheR " .. REQ.label .. " " .. os.date("%d.%m %H:%M:%S")
    local applied, still, noTape = 0, false, 0
    local ok, err = pcall(function()
        -- The tape effect of a VHS look is a node on the clip; any other grade takes it off.
        local under = item
        local clips = onTrack(REQ.all)
        if REQ.tape then
            -- One clip that refuses the node must not stop the others.
            for _, clip in ipairs(clips) do
                item = clip
                if not pcall(setFx, "vhs", REQ.tape) then noTape = noTape + 1 end
            end
        else
            removeFx("vhs", clips)
        end
        item = under
        for _, clip in ipairs(clips) do
            -- A new colour version, so the existing grade stays one click away.
            if clip:AddVersion(version, 0) and clip:GetNodeGraph():SetLUT(1, REQ.lut) then applied = applied + 1 end
        end
        need(applied > 0, "Resolve did not accept the LUT")
        local gallery = project:GetGallery()
        local album
        for _, a in ipairs(gallery:GetGalleryPowerGradeAlbums()) do
            if gallery:GetAlbumName(a) == "SpeedFX" then album = a end
        end
        if not album then
            album = need(gallery:CreateGalleryPowerGradeAlbum(), "Cannot create a PowerGrade album")
            gallery:SetAlbumName(album, "SpeedFX")
        end
        -- The still is taken from the clip under the playhead, so go back to it first.
        timeline:SetCurrentTimecode(playhead)
        bmd.wait(0.5)
        -- A preset is saved once, however often it is used.
        for _, old in ipairs(REQ.once and album:GetStills() or {}) do
            if album:GetLabel(old) == REQ.label then still = true end
        end
        if not still then
            local previous = gallery:GetCurrentStillAlbum()
            gallery:SetCurrentStillAlbum(album)
            local grabbed = timeline:GrabStill()
            if grabbed then still = true; album:SetLabel(grabbed, REQ.label) end
            if previous then gallery:SetCurrentStillAlbum(previous) end
        end
    end)
    if page then resolve:OpenPage(page) end
    timeline:SetCurrentTimecode(playhead)
    if not ok then error(err, 0) end
    return "Grade applied to " .. applied .. " clip(s)" .. (noTape > 0 and (", tape noise failed on " .. noTape) or "") .. (still and ", PowerGrade saved in album SpeedFX" or
        " (PowerGrade still was not grabbed: open the Color page and try again)")
end

-- ---- DLSS 5 NR through Visual Enhancer: render the clip, process the file outside, put the result on top ----
local DLSS = "SpeedFX DLSS"

function actions.dlssRender()
    need(not project:IsRenderingInProgress(), "Resolve is rendering already")
    local from, to = item:GetStart(), item:GetEnd()
    if REQ.seconds then
        local fps = tonumber(timeline:GetSetting("timelineFrameRate"))
        local at = timecodeToFrame(timeline:GetCurrentTimecode(), fps)
        if at >= from and at < to then from = at end
        to = math.min(to, from + math.floor(REQ.seconds * fps + 0.5))
    end
    local page, playhead = resolve:GetCurrentPage(), timeline:GetCurrentTimecode()
    need(project:SetCurrentRenderFormatAndCodec("mp4", "H264_NVIDIA")
        or project:SetCurrentRenderFormatAndCodec("mp4", "H264"), "H.264 is not available")
    need(project:SetRenderSettings({ SelectAllFrames = false, MarkIn = from, MarkOut = to - 1, TargetDir = REQ.dir,
        CustomName = REQ.name, ExportVideo = true, ExportAudio = false }), "Cannot set up the render")
    local job = need(project:AddRenderJob(), "Cannot add a render job")
    need(project:StartRendering(job), "Render did not start")
    while project:IsRenderingInProgress() do bmd.wait(0.5) end
    local status = project:GetRenderJobStatus(job)
    project:DeleteRenderJob(job)
    project:SetRenderSettings({ SelectAllFrames = true })
    if page then resolve:OpenPage(page) end
    timeline:SetCurrentTimecode(playhead)
    need(status.JobStatus == "Complete", "Render failed: " .. tostring(status.Error or status.JobStatus))
    return from .. ";" .. (to - from)
end

function actions.dlssPlace()
    local added = project:GetMediaPool():ImportMedia({ native(REQ.file) })
    local media = need(added and added[1], "Cannot import the processed file")
    local track
    for t = 1, timeline:GetTrackCount("video") do
        if timeline:GetTrackName("video", t) == DLSS then
            local free = true
            for _, clip in ipairs(timeline:GetItemListInTrack("video", t)) do
                if clip:GetStart() < REQ.start + REQ.duration and clip:GetEnd() > REQ.start then free = false end
            end
            if free then track = t break end
        end
    end
    if not track then
        need(timeline:AddTrack("video"), "Cannot add a video track")
        track = timeline:GetTrackCount("video")
        timeline:SetTrackName("video", track, DLSS)
    end
    local playhead = timeline:GetCurrentTimecode()
    local frames = tonumber(media:GetClipProperty("Frames")) or REQ.duration
    local made = project:GetMediaPool():AppendToTimeline({ { mediaPoolItem = media, startFrame = 0,
        endFrame = math.min(frames, REQ.duration), recordFrame = REQ.start, trackIndex = track, mediaType = 1 } })
    timeline:SetCurrentTimecode(playhead)
    need(made and made[1], "Cannot place the processed clip")
    return "DLSS result is on track V" .. track .. ". Disable the track to compare"
end

-- ---- Beat markers ----
local BEAT = "sfx-beat"

-- The selected clip with sound, else the one under the playhead, else the first on the audio tracks.
local function audioClip()
    local function hasSound(clip)
        local media = clip:GetMediaPoolItem()
        return media and (media:GetClipProperty("Type") or ""):find("Audio") and media:GetClipProperty("File Path") ~= ""
    end
    for _, clip in ipairs(timeline.GetSelectedClips and timeline:GetSelectedClips() or {}) do
        if hasSound(clip) then return clip end
    end
    local at = timecodeToFrame(timeline:GetCurrentTimecode(), tonumber(timeline:GetSetting("timelineFrameRate")))
    local first
    for track = 1, timeline:GetTrackCount("audio") do
        for _, clip in ipairs(timeline:GetItemListInTrack("audio", track) or {}) do
            if hasSound(clip) then
                if clip:GetStart() <= at and at < clip:GetEnd() then return clip end
                first = first or clip
            end
        end
    end
    return need(first, "There is no audio on the timeline")
end

function actions.audioInfo()
    local clip = audioClip()
    local fps = tonumber(timeline:GetSetting("timelineFrameRate"))
    return table.concat({ clip:GetMediaPoolItem():GetClipProperty("File Path"), clip:GetSourceStartTime(),
        clip:GetStart() - timeline:GetStartFrame(), clip:GetDuration(), fps, (clip:GetName():gsub("[;\r\n]", " ")) }, ";")
end

local function clearBeats()
    local n = 0
    for frame, marker in pairs(timeline:GetMarkers() or {}) do
        if (marker.customData or ""):sub(1, #BEAT) == BEAT and timeline:DeleteMarkerAtFrame(frame) then n = n + 1 end
    end
    return n
end

function actions.beatClear()
    return "Removed " .. clearBeats() .. " beat markers"
end

function actions.beatMarkers()
    clearBeats()
    local made, taken = 0, 0
    for k, frame in ipairs(REQ.frames) do
        -- A frame that already has a marker of the user keeps it.
        if timeline:AddMarker(frame, REQ.color, "Beat " .. k, "", 1, BEAT .. ":" .. k) then made = made + 1 else taken = taken + 1 end
    end
    need(made > 0, "Resolve did not add the markers")
    return made .. " markers on the timeline" .. (taken > 0 and (", " .. taken .. " frames already had one") or "")
end

-- ---- Effects and speed on the beats ----
-- The selected video clips, else the one under the playhead. base: the original under a native ramp.
local function beatTargets(base)
    local picked = {}
    for _, clip in ipairs(timeline.GetSelectedClips and timeline:GetSelectedClips() or {}) do
        local info = clip:GetTrackTypeAndIndex()
        if info and info[1] == "video" then picked[#picked + 1] = clip end
    end
    if #picked == 0 then picked[1] = need(timeline:GetCurrentVideoItem(), "Select clips or put the playhead on one") end
    if not base then return picked end
    local list, seen = {}, {}
    for _, clip in ipairs(picked) do
        item = clip
        local original = baseClip()
        if not seen[original:GetUniqueId()] then
            seen[original:GetUniqueId()] = true
            list[#list + 1] = original
        end
    end
    return list
end

function actions.beatClips()
    local out = {}
    for _, clip in ipairs(beatTargets(true)) do
        out[#out + 1] = clip:GetUniqueId() .. "," .. (clip:GetStart() - timeline:GetStartFrame()) .. "," .. clip:GetDuration()
    end
    return table.concat(out, ";")
end

-- A flash on each hit. hits: comp frames from the clip start, ascending; len: frames to fade.
local function flashHits(comp, hits, len, strength)
    local s, e = range(comp)
    remove(comp, FLASH)
    local node = insertBefore(comp, consumerOf(comp, FLASH), "BrightnessContrast", FLASH)
    node:AddModifier("Gain", "BezierSpline")
    local peak = 1.8 * strength
    for i = 0, math.floor(e - s + 0.5) do
        local since
        for _, h in ipairs(hits) do if h <= i then since = i - h end end
        local k = since and math.max(0, 1 - since / len) or 0
        node:SetInput("Gain", 1 + peak * k * k, s + i)
    end
    need(node:GetInput("Gain", s + hits[1]) > 1 + peak / 2, "Flash keyframes were not written")
end

-- REQ.frames: hits in frames from the timeline start.
function actions.beatFx()
    local fps = tonumber(timeline:GetSetting("timelineFrameRate"))
    local clips, done, failed, last = beatTargets(), 0, 0, nil
    for k, clip in ipairs(clips) do
        local first, duration = clip:GetStart() - timeline:GetStartFrame(), clip:GetDuration()
        local offsets = {}
        for _, frame in ipairs(REQ.frames) do
            if frame >= first and frame < first + duration then offsets[#offsets + 1] = frame - first end
        end
        if #offsets > 0 then
            item = clip
            print("SPEEDFX_PROGRESS|Clip " .. k .. "/" .. #clips); io.stdout:flush()
            local ok, err = pcall(function()
                local comp = getComp(true)
                local s, e = range(comp)
                local n = math.floor(e - s + 0.5)
                local seconds, compFrames = {}, {}
                for i, off in ipairs(offsets) do
                    seconds[i] = off / fps
                    compFrames[i] = math.floor(off * n / duration + 0.5)
                end
                REQ.effect, REQ.intensity = "beatShake", REQ.strength
                actions.motion(seconds)
                comp:Lock()
                local flashed, why = pcall(flashHits, comp, compFrames, math.max(2, fps * 0.2 * n / duration), REQ.strength)
                if not flashed then remove(comp, FLASH) end
                comp:Unlock()
                need(flashed, why)
                commit()
            end)
            if ok then done = done + 1 else failed, last = failed + 1, err end
        end
    end
    need(done > 0, last or "No hits inside the selected clips")
    return "Flash and shake on " .. done .. " clip(s)" .. (failed > 0 and (", " .. failed .. " failed: " .. tostring(last)) or "")
end

-- REQ.jobs: { id, positions } per clip. The clip keeps its length, so the hits stay where they are.
function actions.beatRemap()
    local wanted = {}
    for _, clip in ipairs(beatTargets(true)) do wanted[clip:GetUniqueId()] = clip end
    local done, failed, last = 0, 0, nil
    for k, job in ipairs(REQ.jobs) do
        print("SPEEDFX_PROGRESS|Clip " .. k .. "/" .. #REQ.jobs); io.stdout:flush()
        local ok, err = pcall(function()
            item = need(wanted[job.id], "The selection changed: press the button again")
            removeRamp(item)
            REQ.positions = job.positions
            actions.remap()
            commit()
        end)
        if ok then done = done + 1 else failed, last = failed + 1, err end
    end
    need(done > 0, last or "No clips")
    return "Speed ramp on " .. done .. " clip(s)" .. (failed > 0 and (", " .. failed .. " failed: " .. tostring(last)) or "")
end

local function say(text)
    print("SPEEDFX_PROGRESS|" .. text)
    io.stdout:flush()
end

local function findClip(folder, file)
    local wanted = native(file:lower())
    for _, clip in ipairs(folder:GetClipList()) do
        if (clip:GetClipProperty("File Path") or ""):lower() == wanted then return clip end
    end
    for _, sub in ipairs(folder:GetSubFolderList()) do
        local found = findClip(sub, file)
        if found then return found end
    end
end

local function mediaClip(file)
    local pool = project:GetMediaPool()
    local clip = findClip(pool:GetRootFolder(), file)
    if clip then return clip end
    local added = pool:ImportMedia({ native(file) })
    return need(added and added[1], "Cannot import " .. file)
end

function actions.fps()
    return tostring(need(tonumber(mediaClip(REQ.path):GetClipProperty("FPS")), "Unknown frame rate"))
end

function actions.stopRender()
    project:StopRendering()
    -- A job can only be deleted once rendering has really stopped.
    for _ = 1, 50 do
        if not project:IsRenderingInProgress() then break end
        bmd.wait(0.2)
    end
    for _, job in ipairs(project:GetRenderJobList()) do
        if (job.OutputFilename or ""):match("^SpeedFX_%d+") and project:GetRenderJobStatus(job.JobId).JobStatus ~= "Complete" then
            project:DeleteRenderJob(job.JobId)
            os.remove(job.TargetDir .. "/" .. job.OutputFilename)
        end
    end
    return "Stopped"
end

function actions.build()
    local pool = project:GetMediaPool()
    say("Importing media")
    local clips = {}
    for _, shot in ipairs(REQ.shots) do clips[shot.path] = clips[shot.path] or mediaClip(shot.path) end
    local music = REQ.music and REQ.music ~= "" and mediaClip(REQ.music)

    -- into: an existing timeline to build on, above its own tracks and from one frame on it.
    if REQ.into then
        timeline = REQ.into
    else
        timeline = need(pool:CreateEmptyTimeline(REQ.name), "Cannot create a timeline")
        project:SetCurrentTimeline(timeline)
        timeline:SetSetting("useCustomSettings", "1")
        timeline:SetSetting("timelineResolutionWidth", tostring(REQ.width))
        timeline:SetSetting("timelineResolutionHeight", tostring(REQ.height))
        timeline:SetSetting("timelineFrameRate", tostring(REQ.fps))
        need(tonumber(timeline:GetSetting("timelineFrameRate")) == REQ.fps, "Cannot set the timeline frame rate")
    end
    local origin = REQ.spot or timeline:GetStartFrame()

    local track = (REQ.base or 0) + (REQ.track or 1)
    while timeline:GetTrackCount("video") < track do need(timeline:AddTrack("video"), "Cannot add a video track") end
    local items = {}
    for k, shot in ipairs(REQ.shots) do
        say("Placing clip " .. k .. "/" .. #REQ.shots)
        local clip = clips[shot.path]
        local fps = tonumber(clip:GetClipProperty("FPS"))
        local first = math.floor(shot.t * fps + 0.5)
        local added = pool:AppendToTimeline({ { mediaPoolItem = clip, startFrame = first,
            endFrame = first + math.ceil(shot.len * fps / REQ.fps - 0.001), recordFrame = origin + shot.at,
            trackIndex = track, mediaType = 1 } })
        items[k] = need(added and added[1], "Cannot place clip " .. k)
        items[k]:SetProperty("ZoomX", shot.zoom)
        items[k]:SetProperty("ZoomY", shot.zoom)
        -- Makes room for the card beside the subject.
        if shot.pan or shot.tilt then move(items[k], clip, shot.pan or 0, shot.tilt or 0) end
    end

    if music then
        local musicFps = tonumber(music:GetClipProperty("FPS")) or REQ.fps
        local first = math.floor(REQ.musicStart * musicFps + 0.5)
        need(pool:AppendToTimeline({ { mediaPoolItem = music, startFrame = first,
            endFrame = first + math.floor(REQ.frames / REQ.fps * musicFps), recordFrame = origin,
            trackIndex = 1, mediaType = 2 } }), "Cannot place the music")
    end

    local failed, why = 0, nil
    local function try(f)
        local ok, err = pcall(f)
        if not ok then failed, why = failed + 1, why or tostring(err) end
    end
    for k, shot in ipairs(REQ.shots) do
        item = items[k]
        if shot.curve > 0 or shot.effect ~= "" then say("Animating clip " .. k .. "/" .. #REQ.shots) end
        if shot.curve > 0 then
            REQ.positions, REQ.smooth = REQ.curves[shot.curve], true
            try(actions.remap)
        end
        if shot.effect ~= "" then
            REQ.effect, REQ.fromPlayhead = shot.effect, false
            try(function() actions.motion(shot.hits or nil) end)
        end
    end

    for k, shot in ipairs(REQ.shots) do
        if shot.glitch > 0 or shot.flash > 0 or shot.style then
            say("Adding hits " .. k .. "/" .. #REQ.shots)
            try(function()
                item = items[k]
                local comp = getComp(true)
                comp:Lock()
                local done, err = pcall(function()
                    if shot.speed and shot.speed < 1 then slow(comp, shot.speed) end
                    if shot.style then ink(comp, shot) end
                    if shot.glow and shot.glow > 0 then softGlow(comp, shot.glow, REQ.radius) end
                    if shot.glitch > 0 then glitch(comp, shot.glitch) end
                    if shot.flash > 0 then flash(comp, shot.flash) end
                end)
                comp:Unlock()
                if not done then error(err, 0) end
            end)
        end
        item = items[k]
        try(commit)
        -- The look is a plain CDL on the Color page, so it can be changed by hand.
        if shot.cdl and not items[k]:SetCDL(shot.cdl) then failed = failed + 1 end
    end

    say("Adding transitions")
    local missed = 0
    for k, shot in ipairs(REQ.shots) do
        if shot.transition ~= "" then
            if not items[k]:AddTransition({ type = shot.transition, category = "fusion", position = "end",
                alignment = "center", duration = shot.transitionFrames }) then missed = missed + 1 end
        end
    end

    local message = "Timeline " .. REQ.name .. " ready"
    if failed + missed > 0 then message = message .. " (" .. failed .. " effects, " .. missed .. " transitions failed" .. (why and ": " .. why or "") .. ")" end

    if REQ.render then
        say("Rendering")
        -- The NVIDIA encoder gives smaller files; Resolve rejects a bitrate setting here.
        need(project:SetCurrentRenderFormatAndCodec("mp4", "H264_NVIDIA")
            or project:SetCurrentRenderFormatAndCodec("mp4", "H264"), "H.264 is not available")
        project:SetRenderSettings({ SelectAllFrames = true, TargetDir = REQ.render.dir, CustomName = REQ.render.name,
            FormatWidth = REQ.width, FormatHeight = REQ.height, ExportVideo = true, ExportAudio = true })
        local job = need(project:AddRenderJob(), "Cannot add a render job")
        need(project:StartRendering(job), "Render did not start")
        while project:IsRenderingInProgress() do
            local status = project:GetRenderJobStatus(job)
            say("Rendering " .. tostring(status.CompletionPercentage or 0) .. "%")
            bmd.wait(1)
        end
        local status = project:GetRenderJobStatus(job)
        project:DeleteRenderJob(job)
        need(status.JobStatus == "Complete", "Render failed: " .. tostring(status.Error or status.JobStatus))
        message = message .. ". Saved " .. REQ.render.dir .. "/" .. REQ.render.name .. ".mp4"
    end
    return message
end

-- ---- Symbiote edit ----
-- The clips of the open timeline that come from video files, and the first other sound on it.
function actions.symClips()
    local current = need(project:GetCurrentTimeline(), "Open a timeline first")
    local redirected
    -- Pressing the button again while its own result is open must cut the footage, not the previous cut.
    if current:GetName():find("^DavincheR Symbiote") then
        local source
        for i = 1, project:GetTimelineCount() do
            local other = project:GetTimelineByIndex(i)
            if other:GetUniqueId() == REQ.source then source = other end
        end
        need(source, "Open the timeline with your footage first")
        -- A one-shot copy runs on the same clock: the playhead just moved there says which shot is meant.
        if current:GetName():find("^DavincheR Symbiote in ") and REQ.scope ~= "all" then
            local at = current:GetCurrentTimecode()
            project:SetCurrentTimeline(source)
            source:SetCurrentTimecode(at)
            redirected = true
        end
        current = source
    end
    local fps = tonumber(current:GetSetting("timelineFrameRate"))
    local only, from, to
    if REQ.scope and REQ.scope ~= "all" then
        project:SetCurrentTimeline(current)
        for _, picked in ipairs(REQ.scope == "clip" and not redirected and current.GetSelectedClips and current:GetSelectedClips() or {}) do
            local info = picked:GetTrackTypeAndIndex()
            if info and info[1] == "video" then only = picked break end
        end
        only = need(only or current:GetCurrentVideoItem(), "Put the playhead on the shot")
        from, to = only:GetStart(), only:GetStart() + only:GetDuration()
        if REQ.scope == "playhead" then
            local at = timecodeToFrame(current:GetCurrentTimecode(), fps)
            need(at >= from and at < to, "Put the playhead on the shot")
            from, to = at, math.min(to, at + math.floor(REQ.seconds * fps + 0.5))
        end
        need((to - from) / fps <= 60, "The shot is longer than 60 s: cut it, or take it from the playhead")
        need((to - from) / fps >= 0.5, "The shot is shorter than half a second")
    end
    local clips, seen = {}, {}
    for track = 1, current:GetTrackCount("video") do
        for _, clip in ipairs(current:GetItemListInTrack("video", track) or {}) do
            local media = clip:GetMediaPoolItem()
            local path = media and media:GetClipProperty("File Path") or ""
            local w, h = tostring(media and media:GetClipProperty("Resolution") or ""):match("(%d+)x(%d+)")
            if (not only or clip:GetUniqueId() == only:GetUniqueId())
                and path ~= "" and w and media:GetClipProperty("Type") ~= "Still" and not path:find("[/\\]back_%[") then
                local sfps = tonumber(media:GetClipProperty("FPS")) or fps
                seen[path] = true
                local alpha = media:GetClipProperty("Alpha mode")
                local skip = only and (from - clip:GetStart()) / fps or 0
                local length = only and (to - from) / fps or clip:GetDuration() / fps
                clips[#clips + 1] = { at = clip:GetStart(), line = table.concat({ path, clip:GetSourceStartFrame() / sfps + skip, length, w, h,
                    (alpha ~= "" and alpha ~= "None") and 1 or 0 }, "*") }
            end
        end
    end
    table.sort(clips, function(a, b) return a.at < b.at end)
    for k, clip in ipairs(clips) do clips[k] = clip.line end
    local audio = ""
    for track = 1, current:GetTrackCount("audio") do
        for _, clip in ipairs(current:GetItemListInTrack("audio", track) or {}) do
            local media = clip:GetMediaPoolItem()
            local path = media and media:GetClipProperty("File Path") or ""
            if audio == "" and path ~= "" and not seen[path] then audio = path end
        end
    end
    return table.concat({ fps, current:GetSetting("timelineResolutionWidth"), current:GetSetting("timelineResolutionHeight") }, "*")
        .. "?" .. table.concat(clips, "|") .. "?" .. audio .. "?" .. current:GetUniqueId()
        .. "?" .. (only and (from .. "*" .. (to - from)) or "")
end

-- A Text+ of exactly this length on a track of the edit. Resolve cannot place a title there directly, so it is made on a
-- timeline of its own and that timeline is appended: Resolve lays its title down as an ordinary clip.
local TITLES = {
    title = { track = 2, y = 0.8, size = 0.25, fit = 2.0, color = { 0.88, 0.05, 0.08 } },
    about = { track = 3, y = 0.52, size = 0.032, fit = 1.4, color = { 0.95, 0.93, 0.92 }, font = "Arial", style = "Bold" },
    hook = { track = 5, y = 0.18, size = 0.1, fit = 1.5, color = { 1, 1, 1 } },
    icon = { track = 2 }, -- painted by the panel
    name = { track = 3, y = 0.56, tallY = 0.25, size = 0.072, fit = 0.75, color = { 0.93, 0.07, 0.09 }, left = true },
    desc = { track = 4, y = 0.44, tallY = 0.17, size = 0.026, fit = 0.86, color = { 0.95, 0.94, 0.93 }, font = "Bahnschrift", left = true },
}
local function addTitle(pool, main, folder, title, name)
    local look = TITLES[title.kind]
    local tall = REQ.height > REQ.width
    pool:SetCurrentFolder(folder)
    local helper = need(pool:CreateEmptyTimeline(name), "Cannot create a title")
    project:SetCurrentTimeline(helper)
    -- Same frame rate as the edit, so title frames and edit frames are the same thing.
    helper:SetSetting("useCustomSettings", "1")
    helper:SetSetting("timelineResolutionWidth", tostring(REQ.width))
    helper:SetSetting("timelineResolutionHeight", tostring(REQ.height))
    helper:SetSetting("timelineFrameRate", tostring(REQ.fps))
    local made = need(helper:InsertFusionTitleIntoTimeline("Text+"), "Cannot insert a Text+ title")
    local text = need(made:GetFusionCompByIndex(1):FindTool("Template"), "The title has no text node")
    text:SetInput("Font", look.font or REQ.font)
    text:SetInput("Style", look.style or "Regular")
    text:SetInput("StyledText", title.text)
    -- The longest line must still fit the width of the frame.
    local longest = 1
    for line in title.text:gmatch("[^\n]+") do longest = math.max(longest, select(2, line:gsub("[^\128-\191]", ""))) end
    text:SetInput("Size", math.min(look.size, look.fit / longest))
    text:SetInput("Red1", look.color[1])
    text:SetInput("Green1", look.color[2])
    text:SetInput("Blue1", look.color[3])
    if look.left then
        text:SetInput("HorizontalLeftCenterRight", -1)
        text:SetInput("VerticalTopCenterBottom", 1)
        text:SetInput("Center", { tall and 0.08 or 0.06, tall and look.tallY or look.y })
        if tall then text:SetInput("Size", math.min(look.size * 1.7, look.fit * 1.25 / longest)) end
    else
        text:SetInput("Center", { 0.5, look.y })
    end
    text:SetInput("Enabled3", 1) -- a soft shadow, so the text reads over bright footage
    if look.left then
        item = made
        pcall(function()
            local comp = getComp(false)
            comp:Lock()
            local ok, err = pcall(function()
                local typed = math.max(2, math.min(title.len - 1, math.floor(#title.text * (title.kind == "name" and 1.5 or 0.35) / (REQ.anim or 1))))
                text:AddModifier("End", "BezierSpline")
                text:SetInput("End", 0, 0)
                text:SetInput("End", 1, typed)
                if title.kind == "name" and REQ.glitch > 0 then glitch(comp, math.min(title.len - 2, math.floor(REQ.fps * 0.4 * REQ.glitch / (REQ.anim or 1)))) end
            end)
            comp:Unlock()
            if not ok then error(err, 0) end
            commit()
        end)
    end
    local item
    for _, clip in ipairs(folder:GetClipList()) do if clip:GetName() == name then item = clip end end
    project:SetCurrentTimeline(main)
    local before = #(main:GetItemListInTrack("video", look.track) or {})
    pool:AppendToTimeline({ { mediaPoolItem = need(item, "Cannot find the title"), startFrame = 0, endFrame = title.len,
        trackIndex = look.track, recordFrame = (REQ.spot or main:GetStartFrame()) + title.at } })
    local placed = #(main:GetItemListInTrack("video", look.track) or {}) > before
    pool:DeleteTimelines({ helper })
    return placed
end

-- Tracks from the bottom: painted background, big title, description, the footage, the opening line. A cut-out subject
-- stands in front of the texts; footage that fills the frame goes under them.
-- One shot only: a copy of the user's timeline, where the layers go on new tracks over that shot. The rest of the video
-- and its sound stay as they are.
local function copyOfSource()
    local source
    for i = 1, project:GetTimelineCount() do
        local other = project:GetTimelineByIndex(i)
        if other:GetUniqueId() == REQ.source then source = other end
    end
    need(source, "Your timeline is gone")
    project:SetCurrentTimeline(source)
    REQ.playhead = source:GetCurrentTimecode()
    local copy = need(source:DuplicateTimeline("DavincheR Symbiote in " .. source:GetName() .. " " .. os.date("%H%M%S")), "Cannot copy your timeline")
    project:SetCurrentTimeline(copy)
    return copy
end

function actions.symbiote()
    resolve:OpenPage("edit")
    local pool = project:GetMediaPool()
    local root = pool:GetRootFolder()
    local names = { "Background", "Title", "Description", "Subject", "Opening line" }
    REQ.track = 4
    if REQ.card then
        names = { "Background", "Subject", "Icon", "Name", "Description" }
        REQ.track, TITLES.icon.track, TITLES.name.track, TITLES.desc.track = 2, 3, 4, 5
    elseif not REQ.cut then
        names = { "Background", "Footage", "Title", "Description", "Opening line" }
        REQ.track, TITLES.title.track, TITLES.about.track = 2, 3, 4
    end
    if REQ.spot then
        REQ.into = copyOfSource()
        REQ.base = REQ.into:GetTrackCount("video")
        for _, look in pairs(TITLES) do if look.track then look.track = look.track + REQ.base end end
    end
    local base = REQ.base or 0
    local message = actions.build()
    local main = timeline
    while main:GetTrackCount("video") < base + 5 do need(main:AddTrack("video"), "Cannot add a video track") end
    for track, name in ipairs(names) do
        main:SetTrackName("video", base + track, name)
    end

    say("Adding the background")
    local folder
    for _, sub in ipairs(root:GetSubFolderList()) do if sub:GetName() == "DavincheR" then folder = sub end end
    folder = folder or need(pool:AddSubFolder(root, "DavincheR"), "Cannot add a media pool folder")
    pool:SetCurrentFolder(folder)
    -- Layers painted by the panel: picture sequences, which Resolve places to the frame (single stills it does not).
    local function layer(dir, track, what)
        local seq = pool:ImportMedia({ { FilePath = native(dir .. "/back_%05d.png"), StartIndex = 0, EndIndex = REQ.frames - 1 } })
        seq = need(seq and seq[1], "Cannot import " .. what)
        seq:SetClipProperty("FPS", tostring(REQ.fps))
        local placed = pool:AppendToTimeline({ { mediaPoolItem = seq, startFrame = 0, endFrame = REQ.frames, trackIndex = track,
            recordFrame = REQ.spot or main:GetStartFrame(), mediaType = 1 } })
        need(placed and placed[1], "Cannot place " .. what)
    end
    layer(REQ.background, base + 1, "the background")
    if REQ.iconLayer and REQ.iconLayer ~= "" then layer(REQ.iconLayer, TITLES.icon.track, "the icons") end

    local lost = 0
    for k, title in ipairs(REQ.titles) do
        say("Writing text " .. k .. "/" .. #REQ.titles)
        local ok, done
        ok, done = pcall(addTitle, pool, main, folder, title, "Symbiote text " .. os.time() .. " " .. k)
        if not ok or not done then lost = lost + 1 end
    end
    project:SetCurrentTimeline(main)
    pool:SetCurrentFolder(root)
    main:SetCurrentTimecode(REQ.playhead or main:GetStartTimecode())
    local tail = (lost > 0 and (", " .. lost .. " text(s) failed") or "") .. ". Your own timeline is unchanged; edit the texts in the Inspector."
    if REQ.spot then return "The shot is done in \"" .. main:GetName() .. "\"" .. tail end
    return message .. tail
end

local ok, result = pcall(function()
    item = nil
    local run = need(actions[REQ.action], "Unknown action")
    if REQ.action == "dlssPlace" or REQ.action == "audioInfo" or REQ.action == "beatMarkers" or REQ.action == "beatClear" or REQ.action == "seek" or REQ.action == "frame" or REQ.action == "beatClips" or REQ.action == "beatFx" or REQ.action == "beatRemap" then timeline = need(project:GetCurrentTimeline(), "Open a timeline first") end
    local onClip = { remap = true, motion = true, reset = true, transition = true, fx = true, fxRemove = true, superscale = true,
        clipInfo = true, playhead = true, ramp = true, rampRemove = true, speed = true, source = true, grade = true, dlssRender = true }
    if onClip[REQ.action] then
        timeline = need(project:GetCurrentTimeline(), "Open a timeline first")
        -- A still grab always shows the clip under the playhead, so colour work stays with it.
        if REQ.action ~= "source" and REQ.action ~= "grade" and REQ.kind ~= "vhs" then
            for _, picked in ipairs(timeline.GetSelectedClips and timeline:GetSelectedClips() or {}) do
                local info = picked:GetTrackTypeAndIndex()
                if info and info[1] == "video" then item = picked break end
            end
        end
        item = item or need(timeline:GetCurrentVideoItem(), "Select a clip or put the playhead on it")
        -- A curve inside the clip replaces a ramp built above it.
        if REQ.action == "remap" or (REQ.action == "reset" and REQ.target == "remap") then
            item = baseClip()
            local gone = removeRamp(item)
            if gone > 0 and REQ.action == "reset" then run = function() actions.reset() return "Ramp removed, the clip is back" end end
        end
    end
    if REQ.action == "ramp" then
        local upper = item
        item = baseClip()
        if item:GetFusionCompCount() > 0 then
            local comp = getComp(false)
            comp:Lock()
            local removed = remove(comp, REMAP)
            comp:Unlock()
            if removed then commit() end
        end
        item = upper
    end
    if REQ.clip and REQ.clip ~= "" then
        need(baseClip():GetUniqueId() == REQ.clip, "Another clip is selected now: the curve was not applied")
    end
    return run()
end)
print("SPEEDFX|" .. (ok and "OK" or "ERR") .. "|" .. tostring(result))
