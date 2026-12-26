-- Stand-in for the game server while its own scripts load, unchanged. The scripts fill their tables with quests, shops,
-- dialogue and spawns; the end of this file hands those tables to the wiki as JSON.
-- WIKI_READ(path) gives a file below server/GameServer/resource, or nil. WIKI_API lists the server's C++ functions.

math.pow = math.pow or function(a, b) return a ^ b end
math.mod = math.mod or math.fmod
table.getn = table.getn or function(t) return #t end
unpack = unpack or table.unpack
loadstring = loadstring or load
string.gfind = string.gfind or string.gmatch

WIKI = { errors = {}, spawns = {}, entities = {}, berths = {}, weather = {}, maps = {}, missing = {}, calls = {}, places = {} }
local out = WIKI
local function int(v) return math.floor(tonumber(v) or 0) end

print = function() end
io = { close = function() end, open = function()
	return { write = function() end, close = function() end, lines = function() return function() end end, read = function() end }
end }
os.execute = function() return 0 end

-- Every server function that has no stand-in below does nothing. Answers of 1 mean success to the scripts.
for name in string.gmatch(WIKI_API, '%S+') do
	if _G[name] == nil then _G[name] = function() return 1 end end
end
for _, name in ipairs({ 'LG', 'PRINT', 'SystemNotice', 'Notice', 'SetGlobalRates', 'SetLvRates' }) do _G[name] = function() end end

function GetResPath(p) return p end
local function normal(path)
	path = string.lower((string.gsub(path, '\\', '/')))
	return (string.gsub(path, '/+', '/'))
end
function dofile(path)
	local text = WIKI_READ(normal(path))
	if not text or text == '' then
		out.missing[#out.missing + 1] = path
		return
	end
	local chunk, why = loadstring(text, '@' .. path)
	if not chunk then
		out.errors[#out.errors + 1] = path .. ': ' .. tostring(why)
		return
	end
	local ok, result = pcall(chunk)
	if not ok then out.errors[#out.errors + 1] = path .. ': ' .. tostring(result) end
	return result
end

-- Placing things in the world -------------------------------------------------------------------
local map = ''
local file = ''
function SetCurMap(name) map = name; return 1 end
function CreateCha(id, x, y, angle, respawn)
	out.spawns[#out.spawns + 1] = { map, int(id), int(x), int(y), int(respawn), file }
	return 1
end
CreateChaX = CreateCha
CreateChaEx = CreateCha
function AddWeatherRegion(kind, frequency, last, x, y, w, h)
	out.weather[#out.weather + 1] = { map, int(kind), int(frequency), int(last), int(x), int(y), int(w), int(h) }
	return 1
end
function SetMap() return 1 end
function FindNpc(name) return 0 end
function Rand() return 0 end

function WIKI.world(maps)
	for name in string.gmatch(maps, '%S+') do
		map, file = name, name
		out.places[name] = {}
		-- The helpers of the scripts call the server functions; take the data before they do.
		CreateResourceEntity = function(title, cid, info, x, y, dir, item, count, time)
			local e = out.entities
			e[#e + 1] = { name, title, int(cid), int(x), int(y), int(item), int(count), int(time) }
			return 1
		end
		CreateBerthEntity = function(title, cid, info, x, y, dir, berth, x2, y2)
			local e = out.berths
			e[#e + 1] = { name, title, int(x), int(y), int(berth), int(x2), int(y2) }
			return 1
		end
		dofile(name .. '/' .. name .. 'monster_conf.lua')
		dofile(name .. '/' .. name .. 'entity.lua')
	end
	file = 'mlist'
	local run = dofile
	dofile = function(path)
		file = string.match(path, '([^/\\]+)%.lua$') or path
		return run(path)
	end
	dofile('script/monster/mlist.lua')
	dofile = run
end

-- NPCs: each script fills Page, Trade, ExchangeX and NpcMissionList -------------------------------
WIKI.npcs = {}
function WIKI.npc(script)
	local f = _G[script]
	if type(f) ~= 'function' then
		out.errors[#out.errors + 1] = 'NPC script ' .. script .. ' does not exist'
		return
	end
	InitPage()
	InitTrade()
	InitNpcMission()
	ExchangeX = {}
	NpcPointer = 1
	local ok, why = pcall(f)
	if not ok then out.errors[#out.errors + 1] = 'NPC script ' .. script .. ': ' .. tostring(why) end
	local missions = {}
	for i = 1, NpcMissionList.count do
		if NpcMissionList[i] then missions[#missions + 1] = NpcMissionList[i].sid end
	end
	WIKI.npcs[script] = { page = Page, trade = Trade, exchange = ExchangeX, missions = missions }
end

-- Items with a use script (chests, tickets, potions) and NPC trades that are written as code ----------
-- The script runs for a made-up character while GiveItem and friends take notes. Every roll of the dice is walked
-- through, so chances are exact; scripts with too many combinations are sampled instead.
WIKI.uses, WIKI.acts = {}, {}
local EXACT_RUNS, SAMPLES = 20000, 20000
local GOLD = 1000000000
local JOBS = { 8, 9, 12, 13, 14, 16 }
local asked, path, depth, weight, sampling, run
local rolls = math.random
local seed = 7
local function draw()
	seed = (seed * 48271) % 2147483647
	return (seed - 1) / 2147483646
end
local function roll(a, b)
	if not a then
		sampling.needed = true
		return draw()
	end
	if not b then a, b = 1, a end
	a, b = math.floor(a), math.floor(b)
	if b <= a then return a end
	local n = b - a + 1
	if sampling.on then return a + math.min(n - 1, math.floor(draw() * n)) end
	depth = depth + 1
	if not path[depth] then
		path[depth] = { 0, n }
		if n > EXACT_RUNS then sampling.needed = true end
	end
	weight = weight / path[depth][2]
	return a + path[depth][1]
end
local function advance()
	for i = #path, depth + 1, -1 do path[i] = nil end
	while #path > 0 do
		local last = path[#path]
		last[1] = last[1] + 1
		if last[1] < last[2] then return true end
		path[#path] = nil
	end
	return false
end

-- Swaps server functions for ones that take notes in `run`; the result puts the old ones back.
local function hero(who)
	local old = {}
	local function set(names, f)
		for name in string.gmatch(names, '%S+') do
			if old[name] == nil then old[name] = _G[name] or false end
			_G[name] = f
		end
	end
	local function always(v) return function() return v end end
	local function add(list, id, n) list[int(id)] = (list[int(id)] or 0) + int(n) end
	local function money(v) run.money = (run.money or 0) + v end
	set('GetChaAttr GetChaAttrI GetCharaAttr', function(_, id)
		if id == ATTR_LV then return 70 end
		if id == ATTR_GD then return GOLD end
		if id == ATTR_JOB then asked.job = true; return who.job end
		return 100000
	end)
	set('SetChaAttr SetChaAttrI', function(_, id, v) if id == ATTR_GD then money(int(v) - GOLD) end return 1 end)
	set('SetCharaAttr', function(v, _, id) if id == ATTR_GD then money(int(v) - GOLD) end return 1 end)
	set('GetChaTypeID GetChaBody', function() asked.body = true; return who.body end)
	set('GetChaDefaultName', always('Player'))
	set('GetItemName', function(id) return '#' .. tostring(id) end)
	set('GetChaFreeBagGridNum', always(48))
	set('HasLeaveBagGrid BankNoItem EquipNoItem KitbagLock', always(LUA_TRUE))
	set('GetItemID', function(item) asked.item = true; return type(item) == 'table' and item.id or who.item end)
	set('GetItemAttr', always(1000))
	set('GetChaPos', function() return 220000, 278000 end)
	set('CheckBagItem', function(_, id) return who.without[int(id)] and 0 or who.stock end)
	set('GetCtrlBoat', always(nil))
	set('ChaIsBoat GetChaStateLv GetChaGuildID', always(0))
	set('GetMainCha TurnToCha', function(c) return c end)
	set('GetChaMapName', always('garner'))
	set('Notice', always(nil))
	set('SystemNotice HelpInfo HelpInfoX BickerNotice PopupNotice', function(_, a, b)
		local text = type(a) == 'string' and a or b
		if type(text) == 'string' and not who.said then who.said = text end
	end)
	set('GiveItem GiveItemX', function(_, _, id, n) add(run.items, id, n); return 1 end)
	set('MakeItem', function(_, id, n) add(run.items, id, n); return 1, 1, 1 end)
	set('TakeItem', function(_, _, id, n) add(run.takes, id, n); return LUA_TRUE end)
	set('DelBagItem', function(_, id, n) add(run.takes, id, n); return LUA_TRUE end)
	set('AddMoney', function(_, _, n) money(int(n)); return 1 end)
	set('TakeMoney', function(_, _, n) money(-int(n)); return 1 end)
	set('AddState', function(_, _, state, lv, time) run.states[int(state) .. ',' .. int(lv) .. ',' .. int(time)] = 1; return 1 end)
	set('MoveCity', function(_, place) run.places[tostring(place)] = 1; return 1 end)
	set('AddExp', function(_, _, n) run.exp = (run.exp or 0) + int(n); return LUA_TRUE end)
	return function() for k, v in pairs(old) do _G[k] = v or nil end end
end

local function sweep(f, args, who)
	sampling, path, seed = {}, {}, 7
	local r = { items = {}, takes = {}, states = {}, places = {}, total = 0 }
	local function once()
		run = { items = {}, takes = {}, states = {}, places = {} }
		depth, weight = 0, 1
		local steps = 0
		debug.sethook(function() steps = steps + 1; if steps > 200 then error('too long') end end, '', 10000)
		local ok, why = pcall(f, unpack(args))
		debug.sethook()
		if not ok then r.error = tostring(why) end
		local p = sampling.on and 1 or weight
		r.total = r.total + p
		for id, n in pairs(run.items) do r.items[id .. 'x' .. n] = (r.items[id .. 'x' .. n] or 0) + p end
		for _, kind in ipairs({ 'takes', 'states', 'places' }) do for k, v in pairs(run[kind]) do r[kind][k] = v end end
		for _, kind in ipairs({ 'money', 'exp' }) do
			local v = run[kind]
			if v and v ~= 0 then
				local m = r[kind] or { v, v, 0 }
				r[kind] = { math.min(m[1], v), math.max(m[2], v), m[3] + p }
			end
		end
	end
	local restore = hero(who)
	math.random = roll
	local runs = 0
	repeat
		once()
		runs = runs + 1
	until sampling.needed or runs >= EXACT_RUNS or not advance()
	if sampling.needed or runs >= EXACT_RUNS then
		sampling = { on = true }
		r = { items = {}, takes = {}, states = {}, places = {}, total = 0, sampled = true }
		for _ = 1, SAMPLES do once() end
	end
	math.random = rolls
	restore()
	r.said = who.said
	return r
end

-- One result, or one per character or class where the script asks for it and the answer differs.
local function variants(f, args, item, stock, without)
	asked = {}
	local function try(body, job)
		return sweep(f, args, { body = body, job = job, item = item, stock = stock, without = without or {} })
	end
	local first = try(1, 8)
	local list = { first }
	local by = { asked.body and { 1, 2, 3, 4 } or { 1 }, asked.job and JOBS or { 8 } }
	local same = WIKI.json(first)
	local differ = { false, false }
	local all = {}
	for _, body in ipairs(by[1]) do
		for _, job in ipairs(by[2]) do
			local r = (body == 1 and job == 8) and first or try(body, job)
			if WIKI.json(r) ~= same then
				if body ~= 1 and job == 8 then differ[1] = true end
				if job ~= 8 then differ[2] = true end
			end
			all[#all + 1] = { r, body, job }
		end
	end
	if differ[1] or differ[2] then
		list = {}
		for _, a in ipairs(all) do
			if (differ[1] or a[2] == 1) and (differ[2] or a[3] == 8) then
				a[1].body, a[1].job = differ[1] and a[2] or nil, differ[2] and a[3] or nil
				list[#list + 1] = a[1]
			end
		end
	end
	return list
end

local known = {}
function WIKI.use(id, script)
	local f = _G[script]
	if type(f) ~= 'function' then return end
	WIKI.uses[id] = known[script] or variants(f, { { player = true }, { id = id }, { id = 0 } }, id, 999)
	if not asked.item then known[script] = WIKI.uses[id] end
end

-- What an NPC's own function hands over. Where it accepts one of several items, each gets its own trade.
function WIKI.act(key, script, ...)
	local f = _G[script]
	if type(f) ~= 'function' then return end
	local trades, without = {}, {}
	local args = { { player = true }, ... }
	for _ = 1, 12 do
		local list = variants(f, args, 0, 999, without)
		for stock = 1, 0, -1 do
			if not next(list[1].items) then list = variants(f, args, 0, stock, without) end
		end
		if not next(list[1].items) and #trades > 0 then break end
		trades[#trades + 1] = list
		local taken = next(list[1].takes)
		if not next(list[1].items) or not taken then break end
		for id in pairs(list[1].takes) do without[id] = true end
	end
	WIKI.acts[key] = trades
end

-- Skills: what the server's own functions say about each level ---------------------------------------
WIKI.skills = {}
function WIKI.skill(id, sp, cooldown, energy, endure)
	local r = {}
	for name, f in pairs({ sp = sp, cooldown = cooldown, energy = energy, endure = endure }) do
		if type(_G[f]) == 'function' then
			local values = {}
			for lv = 1, 10 do
				local ok, v = pcall(_G[f], lv)
				values[lv] = ok and tonumber(v) or 0
			end
			r[name] = values
		end
	end
	WIKI.skills[id] = r
end

-- Entrances of maps that open at set times --------------------------------------------------------
WIKI.gates = {}
function WIKI.gate(name)
	local g = { rules = {} }
	local function rule(key) return function(_, v) g.rules[key] = v; return 1 end end
	local keep = {}
	local function set(k, f) if keep[k] == nil then keep[k] = _G[k] end; _G[k] = f end
	for _, key in ipairs({ 'MapCanSavePos', 'MapCanPK', 'MapCanTeam', 'MapType', 'MapCanStall', 'SingleMapCopyPlyNum', 'MapCanGuild' }) do set(key, rule(key)) end
	set('SetMapEntryMapName', function(_, v) g.from = v; return 1 end)
	set('SetMapEntryTime', function(_, first, every, open, close) g.time = { first, every, open, close }; return 1 end)
	for _, f in ipairs({ 'config', 'init_entry', 'config_entry' }) do _G[f] = nil end
	dofile(name .. '/ctrl.lua')
	dofile(name .. '/entry.lua')
	pcall(function() config(1) end)
	pcall(function() init_entry(1) end)
	g.at = {}
	local seen = {}
	for _ = 1, 200 do
		local ok, x, y = pcall(function() return _G['get_map_entry_pos_' .. name]() end)
		if ok and tonumber(x) and x > 0 and not seen[x .. ' ' .. y] then
			seen[x .. ' ' .. y] = true
			g.at[#g.at + 1] = { x, y }
		end
	end
	local can = _G['can_open_entry_' .. name]
	if type(can) == 'function' then
		g.hours = {}
		for h = 0, 23 do
			set('GetNowTime', function() return h end)
			local fine, v = pcall(can, 1)
			if fine and v == 1 then g.hours[#g.hours + 1] = h end
		end
	end
	local enter = _G['check_can_enter_' .. name]
	if type(enter) == 'function' then
		local lowest, highest
		set('CheckBagItem', function(_, id) g.item = int(id); return 999 end)
		set('SystemNotice', function(_, text) g.said = g.said or text end)
		set('TurnToCha', function(c) return c end)
		set('GetChaFreeBagGridNum', function() return 48 end)
		set('GetCredit', function() return 100000 end)
		set('IsChaStall', function() return LUA_FALSE end)
		for lv = 1, 200 do
			set('IsInTeam', function() return lv % 2 end)
			set('GetChaAttr', function(_, id) if id == ATTR_LV then return math.ceil(lv / 2) end return 100000 end)
			set('GetChaAttrI', GetChaAttr)
			local fine, v = pcall(enter, 1, 1)
			if fine and v == 1 then lowest = lowest or math.ceil(lv / 2); highest = math.ceil(lv / 2) end
		end
		if lowest then g.levels = { lowest, highest } end
	end
	for k, v in pairs(keep) do _G[k] = v end
	WIKI.gates[name] = g
end

-- JSON --------------------------------------------------------------------------------------------
local names
local function nameOf(f)
	if not names then
		names = {}
		for k, v in pairs(_G) do
			if type(v) == 'function' and (not names[v] or k < names[v]) then names[v] = k end
		end
	end
	return names[f] or '?'
end
local escapes = { ['"'] = '\\"', ['\\'] = '\\\\', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
local function quote(s)
	return '"' .. string.gsub(s, '[%c"\\]', function(c) return escapes[c] or string.format('\\u%04x', string.byte(c)) end) .. '"'
end
local function encode(v, depth)
	local t = type(v)
	if t == 'number' then
		if v ~= v or v == math.huge or v == -math.huge then return '0' end
		if v == math.floor(v) and math.abs(v) < 1e15 then return string.format('%d', v) end
		return string.format('%.10g', v)
	elseif t == 'string' then return quote(v)
	elseif t == 'boolean' then return tostring(v)
	elseif t == 'function' then return '{"fn":' .. quote(nameOf(v)) .. '}'
	elseif t ~= 'table' then return 'null'
	end
	if depth > 14 then return 'null' end
	local n = 0
	for _ in pairs(v) do n = n + 1 end
	local parts = {}
	if n > 0 and #v == n then
		for i = 1, n do parts[i] = encode(v[i], depth + 1) end
		return '[' .. table.concat(parts, ',') .. ']'
	end
	for k, x in pairs(v) do parts[#parts + 1] = { tostring(k), x } end
	table.sort(parts, function(a, b) return a[1] < b[1] end)
	for i, p in ipairs(parts) do parts[i] = quote(p[1]) .. ':' .. encode(p[2], depth + 1) end
	return '{' .. table.concat(parts, ',') .. '}'
end
function WIKI.json(v) return encode(v, 0) end
