-- Stand-in for the game server's C++ side. The server's own scripts are loaded on top of this file
-- without any change. Sources: Expand.h, CharScript.cpp, Character.cpp, FightAble.cpp, ItemAttr.cpp.
-- Runs on Lua 5.4 (page) and Lua 5.1 (comparison test).

local floor, ceil = math.floor, math.ceil

SIM = { files = {}, log = {}, items = {}, states = {}, attrMax = {}, noticed = {} }

-- Lua 5.1 functions that the scripts use and later versions dropped -----------------------------
math.pow = math.pow or function(a, b) return a ^ b end
math.mod = math.mod or math.fmod
table.getn = table.getn or function(t) return #t end
unpack = unpack or table.unpack
loadstring = loadstring or load

local function trunc(v)
	v = v or 0
	if v ~= v or v == math.huge or v == -math.huge then return 0 end
	return v < 0 and ceil(v) or floor(v)
end
SIM.trunc = trunc

local function wrap(v, bits)
	local range = 2 ^ bits
	v = trunc(v) % range
	if v >= range / 2 then v = v - range end
	return trunc(v)
end
local function short(v) return wrap(v, 16) end
local function long(v) return wrap(v, 32) end

-- Rounds to C++ `float`. Lua 5.1 has no string.pack; the comparison test supplies its own.
if string.pack then
	SIM.float = function(v) return (string.unpack('<f', string.pack('<f', v))) end
end
local function float(v) return SIM.float(v) end

-- Chance ----------------------------------------------------------------------------------------
-- A small generator, so that the same build always shows the same numbers.
local seed = 1
function SIM.seed(v) seed = v % 2147483647; if seed == 0 then seed = 1 end end
local function draw()
	seed = (seed * 48271) % 2147483647
	return (seed - 1) / 2147483646
end
SIM.roll = 'random' -- or 'low' / 'high' for damage ranges
SIM.chance = nil -- function(rate) instead of a roll

-- Like Lua 5.1: takes fractions, rounds them down.
math.random = function(a, b)
	if not a then return draw() end
	if not b then a, b = 1, a end
	a, b = floor(a), floor(b)
	if b < a then return a end
	if not (a == 0 and b == 1000000000) then
		if SIM.roll == 'low' then return a end
		if SIM.roll == 'high' then return b end
	end
	return a + floor(draw() * (b - a + 1) * 0.999999999999)
end
math.randomseed = function() end

-- Files -----------------------------------------------------------------------------------------
print = function() end
if os then
	os.execute = function() return 0 end
	os.date = os.date or function() return '0' end
end
io = { open = function() return { write = function() end, close = function() end, lines = function() return function() end end, read = function() end } end }
function GetResPath(p) return p end
function dofile(path)
	local name = string.match(string.gsub(path, '\\', '/'), '([^/]+)%.lua$')
	local text = SIM.files[name]
	if not text then return end
	return assert(loadstring(text, '@' .. name))()
end
function SetGlobalRates() end
function SetLvRates() end

-- Characters ------------------------------------------------------------------------------------
function SetChaAttrMax(id, v) SIM.attrMax[id] = v end

local function setAttr(cha, id, v)
	if id == ATTR_GD and v < 0 then v = 0 end
	local max = SIM.attrMax[id]
	if max and v > max then v = max end
	if id == ATTR_HP and cha.watch then cha.watch(cha.attr[id] or 0, v) end
	cha.attr[id] = v
end
SIM.setAttr = setAttr
local function addAttr(cha, id, v) setAttr(cha, id, (cha.attr[id] or 0) + v) end

function GetChaAttr(cha, id) return cha and cha.attr[id] or 0 end
function SetChaAttr(cha, id, v)
	if not cha or cha == 0 then return 0 end
	setAttr(cha, id, long(v))
	return 1
end
function SetChaAttrI(cha, id, v) return SetChaAttr(cha, id, v) end

function SIM.newCha(spec)
	local cha = { player = spec.player, type = spec.type, name = spec.name, attr = {}, worn = {}, skills = {}, states = {}, counted = {} }
	for id = 0, ATTR_MAX_NUM or 250 do cha.attr[id] = 0 end
	-- `CChaAttr::Init`: the table's values are both the base and the starting value.
	for name, v in pairs(spec.attr) do
		local final, base = _G['ATTR_' .. name], _G['ATTR_B' .. name]
		if final then cha.attr[final] = v end
		if base then cha.attr[base] = v end
	end
	for name, id in pairs(_G) do
		if type(name) == 'string' and (string.find(name, '^ATTR_ITEMC_') or string.find(name, '^ATTR_STATEC_')) then cha.attr[id] = ATTR_RADIX end
	end
	for name, v in pairs(spec.set or {}) do cha.attr[_G['ATTR_' .. name]] = v end
	return cha
end

function IsPlayer(cha) return cha and cha.player and 1 or 0 end
function CheckChaRole(cha) return cha.player and 1 or 0 end
function GetChaPlayer(cha) return cha.player and cha or nil end
-- Scripts of ground states ask about a caster that is not there; the C++ side then answers nothing.
function GetChaTypeID(cha) return cha and cha.type end
function GetCharID(cha) return cha.player and 1 or 2 end
function GetChaDefaultName(cha) return cha.name end
GetChaName = GetChaDefaultName
function GetSkillLv(cha, id) return cha.skills[id] or 0 end
function GetChaStateLv(cha, id) return cha.states[id] and cha.states[id].lv or 0 end
function ChaIsBoat() return 0 end
function GetCtrlBoat() return nil end
function GetMainCha(cha) return cha end
function GetChaMapName(cha) return cha and 'garner' or nil end
function GetChaMapType() return 1 end
function GetChaMapCopy() return nil end
function GetMapCopyParam2() return 0 end
function IsChaInRegion() return 0 end
function GetChaGuildID() return 0 end
function GetChaSideID() return 0 end
function GetChaTeamID() return 0 end
function GetChaAIType() return 0 end
function GetChaTarget() return nil end
function GetChaHateByNo() return 0, 0 end
function GetChaSetByRange() return nil end
function GetChaPos(cha) return cha.x or 0, cha.y or 0 end
function GetObjDire() return 0 end
function GetAreaStateLevel(cha, id) return SIM.ground and SIM.ground.id == id and SIM.ground.lv or 0 end
function IsGarnerWiner() return 0 end
function GetPlayerID() return 1 end

-- Things that have no effect on a character sheet.
for _, name in ipairs({
	'AddHate', 'BickerNotice', 'SystemNotice', 'Notice', 'PopupNotice', 'DelBagItem', 'DelCha', 'LG', 'LookEnergy', 'RefreshCha',
	'SetChaEquipValid', 'SetChaKbItemValid2', 'SetRelive', 'SynLook', 'SynChaKitbag', 'SetChaKitbagChange', 'ChaUseSkill2',
	'AddEquipEnergy', 'PlayEffect', 'SetItemPrefix', 'SetItemLv', 'BeatBack',
}) do
	_G[name] = _G[name] or function() end
end
function CheckBagItem() return 99 end
function AddItemEffect() end

-- Items -----------------------------------------------------------------------------------------
-- item = { rec = {id, type, level, name, attr = {…}, lhand, endure, energy, instanced}, inst = {{id, value}…}, forge, level }
local function initAttr(item)
	local a = {}
	for id, v in pairs(item.rec.attr) do a[id] = v end
	a[ITEMATTR_LHAND_VAL] = item.rec.lhand
	a[ITEMATTR_MAXFORGE] = item.rec.forge or 0
	a[ITEMATTR_URE], a[ITEMATTR_MAXURE] = item.endure[1], item.endure[2]
	a[ITEMATTR_ENERGY], a[ITEMATTR_MAXENERGY] = item.energy[1], item.energy[2]
	for _, e in ipairs(item.inst) do a[e[1]] = e[2] end
	item.attr = a
end

function SIM.newItem(spec)
	local rec = spec.rec
	local item = {
		rec = rec, inst = spec.inst or {}, forge = spec.forge or 0, level = spec.level or 0,
		endure = { rec.endure, rec.endure }, energy = { rec.energy, rec.energy },
	}
	initAttr(item)
	return item
end

function GetChaItem(cha, where, slot)
	if where == 1 then return cha.worn[slot] end
	return cha.bag and cha.bag[slot] or nil
end
function GetChaItem2(cha, where, slot) return GetChaItem(cha, where, slot) end
function GetEquipItemP(cha, slot) return cha.worn[slot] end
function GetItemID(item) return type(item) == 'table' and item.rec.id or 0 end
function GetItemType(item) return type(item) == 'table' and item.rec.type or 0 end
function GetItemType2(id) return SIM.items[id] and SIM.items[id].type or 0 end
function GetItemName(id) return SIM.items[id] and SIM.items[id].name or tostring(id) end
function GetItemHoleNum(id) return SIM.holes or 0 end
function GetItemOriginalLv(item) return item.rec.level end
function GetItemForgeParam(item, kind) return kind == 0 and 0 or item.forge end
function SetItemForgeParam(item, _, v) item.forge = v return 1 end
function GetItemAttr(item, id)
	if type(item) ~= 'table' then return 0 end
	if id == ITEMATTR_VAL_LEVEL then return item.level end
	if id == ITEMATTR_VAL_FUSIONID or id == ITEMATTR_VAL_PARAM2 then return 0 end
	if id == ITEMATTR_VAL_PARAM1 then return item.forge end
	return item.attr[id] or 0
end
function SetItemAttr(item, id, v)
	if type(item) ~= 'table' then return 0 end
	if id == ITEMATTR_VAL_LEVEL then item.level = short(v) else item.attr[id] = short(v) end
	return 1
end
function ResetItemFinalAttr(item) initAttr(item) return 1 end
function AddItemFinalAttr(item, id, v)
	if id < 1 or id >= 58 then return 0 end
	item.attr[id] = short((item.attr[id] or 0) + short(v))
	return 1
end

-- `CCharacter::ChangeItem`: adds a worn item's bonuses to the character.
local function count(cha, slot)
	local item = cha.worn[slot]
	if not item then return end
	local up, down = 1, 1
	if item.level > 0 then
		up = float(1 + float(item.level / 100))
		down = float(1 - float((item.level - 10) / 100))
	end
	local function add(from, to, base)
		for id = from, to do
			local v = item.attr[id] or 0
			if v ~= 0 then
				if item.level > 0 then v = trunc(float(v * (v > 0 and up or down))) end
				addAttr(cha, base + id - from, v)
			end
		end
	end
	add(ITEMATTR_COE_STR, ITEMATTR_COE_COL, ATTR_ITEMC_STR)
	add(ITEMATTR_VAL_STR, ITEMATTR_VAL_PDEF, ATTR_ITEMV_STR)
	if slot == 6 then
		local balance = float(1 - float(item.rec.lhand * (100 - cha.attr[ATTR_LHAND_ITEMV]) / 100))
		for _, p in ipairs({ { ITEMATTR_VAL_MNATK, ATTR_ITEMV_MNATK }, { ITEMATTR_VAL_MXATK, ATTR_ITEMV_MXATK } }) do
			local v = item.attr[p[1]] or 0
			addAttr(cha, p[2], -v)
			addAttr(cha, p[2], trunc(float(v * balance)))
		end
	end
end

-- States and skills -----------------------------------------------------------------------------
local function callScript(name, ...)
	local f = _G[name]
	if type(f) == 'function' then return f(...) end
end

-- `CCharacter::AddSkillState`
function AddState(_, cha, id, lv, time)
	if not cha or cha == 0 then return end
	id, lv = trunc(id) % 256, trunc(lv) % 256
	local rec = SIM.states[id]
	if not rec then return end
	local old = cha.states[id]
	cha.states[id] = { lv = lv, time = trunc(time) }
	if SIM.onState then SIM.onState(cha, id, lv, trunc(time)) end
	if old then
		if old.lv == lv then return end
		callScript(rec.remove, cha, old.lv)
	end
	callScript(rec.add, cha, lv)
	return 1
end
function RemoveState(cha, id)
	local old = cha and cha.states and cha.states[id]
	if not old then return end
	cha.states[id] = nil
	callScript(SIM.states[id].remove, cha, old.lv)
	return 1
end
function SetRangeState(id, lv, time) SIM.area = { id = id, lv = lv, time = time } end
function SkillMiss(cha) cha.missed = true end
function SkillCrt(cha) cha.crit = true end
function SkillUnable(cha) cha.unable = true end
function SetSkillRange(...) SIM.range = { ... } end

-- Building a sheet ------------------------------------------------------------------------------
-- `RequiresApparel`: old boss gear that only counts under a look item in the same place.
local NEEDS_LOOK = {}
for _, id in ipairs({
	1124, 2530, 2533, 2536, 2539, 2542, 2545, 1125, 2531, 2534, 2537, 2540, 2543, 2546, 1126, 2532, 2535, 2538, 2541, 2544, 2547, 1127, 2548,
}) do NEEDS_LOOK[id] = true end

-- spec = { cha, items = {{slot, rec, inst, forge, level}…}, skills = {{id, lv, active, passive, usable}…}, states = {{id, lv}…} }
function SIM.build(spec)
	local cha = SIM.newCha(spec.cha)
	for _, i in ipairs(spec.items or {}) do
		local item = SIM.newItem(i)
		check_item_final_data(item)
		cha.worn[i.slot] = item
	end
	local counts = function(slot)
		local item = cha.worn[slot]
		if NEEDS_LOOK[item.rec.id] and not cha.worn[slot + 19] then return false end
		return slot < 19
	end
	cha.idle = {}
	for slot in pairs(cha.worn) do
		if slot ~= 6 and slot < 19 then
			if counts(slot) then count(cha, slot) else cha.idle[#cha.idle + 1] = slot end
		end
	end
	for _, s in ipairs(spec.skills or {}) do cha.skills[s.id] = s.lv end
	for _, s in ipairs(spec.skills or {}) do
		if s.passive and s.usable and s.active ~= '' then callScript(s.active, cha, s.lv) end
	end
	-- The server takes the left hand off and on again whenever a skill is learned, so its share of the
	-- attack is always worked out with the passive skills in place.
	if cha.worn[6] then count(cha, 6) end
	for _, s in ipairs(spec.states or {}) do AddState(cha, cha, s.id, s.lv, s.time or 60) end
	if cha.player then AttrRecheck(cha) end
	setAttr(cha, ATTR_HP, cha.attr[ATTR_MXHP])
	setAttr(cha, ATTR_SP, cha.attr[ATTR_MXSP])
	return cha
end

-- Answers go back as JSON.
local function encode(v)
	local t = type(v)
	if t == 'number' then
		if v ~= v or v == math.huge or v == -math.huge then return 'null' end
		if v == floor(v) then return string.format('%.0f', v) end
		return string.format('%.17g', v)
	elseif t == 'boolean' then return tostring(v)
	elseif t == 'string' then
		return '"' .. string.gsub(v, '[%c"\\\128-\255]', function(c) return string.format('\\u%04x', string.byte(c)) end) .. '"'
	elseif t == 'table' then
		local out = {}
		if #v > 0 or next(v) == nil then
			for i, x in ipairs(v) do out[i] = encode(x) end
			return '[' .. table.concat(out, ',') .. ']'
		end
		for k, x in pairs(v) do out[#out + 1] = encode(tostring(k)) .. ':' .. encode(x) end
		return '{' .. table.concat(out, ',') .. '}'
	end
	return 'null'
end
SIM.encode = encode

local SHOWN = { 'STR', 'AGI', 'DEX', 'CON', 'STA', 'LUK', 'MXHP', 'MXSP', 'MNATK', 'MXATK', 'DEF', 'PDEF', 'HIT', 'FLEE', 'CRT', 'MF', 'HREC', 'SREC', 'ASPD', 'ADIS', 'MSPD', 'COL' }

function SIM.sheet(spec)
	local cha = SIM.build(spec)
	local out = { stats = {}, states = {}, idle = cha.idle }
	for _, k in ipairs(SHOWN) do out.stats[k] = cha.attr[_G['ATTR_' .. k]] end
	return encode(out)
end

-- Damage test -----------------------------------------------------------------------------------
local function copy(t)
	local out = {}
	for k, v in pairs(t) do out[k] = v end
	return out
end

local function snapshot(cha) return { attr = copy(cha.attr), states = copy(cha.states) } end
local function restore(cha, s)
	local attr = cha.attr
	for k, v in pairs(s.attr) do attr[k] = v end
	cha.states = copy(s.states)
	cha.missed, cha.crit, cha.unable = nil, nil, nil
end

-- spec = { atker, defer (character specs), effect, lv, count, seed, self }
-- `self` skills are used on the caster.
function SIM.damage(spec)
	local atker = SIM.build(spec.atker)
	local defer = spec.self and atker or SIM.build(spec.defer)
	-- A wounded caster shows how much a healing skill gives back.
	if spec.self then atker.attr[ATTR_HP] = 1 end
	local a, d = snapshot(atker), snapshot(defer)
	local out = { count = 0, miss = 0, crit = 0, sum = 0, normalSum = 0, critSum = 0, normals = 0, over = 0, healed = 0 }
	local gained = {}
	local hurt, healed = 0, 0
	defer.watch = function(old, new)
		if new < old then hurt = hurt + old - new else healed = healed + new - old end
	end
	SIM.onState = function(cha, id, lv, time)
		local key = (cha == atker and 'atker:' or 'defer:') .. id
		local s = gained[key] or { id = id, lv = lv, time = time, own = cha == atker, uses = 0 }
		if s.seen ~= out.count then s.seen, s.uses = out.count, s.uses + 1 end
		gained[key] = s
	end
	local effect = _G[spec.effect]
	if type(effect) ~= 'function' then
		SIM.onState = nil
		return encode({ missing = spec.effect })
	end
	local function shoot()
		restore(atker, a)
		if defer ~= atker then restore(defer, d) end
		hurt, healed = 0, 0
		effect(atker, defer, spec.lv)
		return hurt
	end
	local function range(v, key)
		local lo, hi = key .. 'Min', key .. 'Max'
		if not out[lo] or v < out[lo] then out[lo] = v end
		if not out[hi] or v > out[hi] then out[hi] = v end
	end
	SIM.seed(spec.seed or 20240501)
	local hp = d.attr[ATTR_MXHP]
	for _ = 1, spec.count do
		local v = shoot()
		out.count = out.count + 1
		out.sum = out.sum + v
		out.healed = out.healed + healed
		if v >= hp then out.over = out.over + 1 end
		if defer.missed then out.miss = out.miss + 1
		elseif defer.crit then
			out.crit = out.crit + 1
			out.critSum = out.critSum + v
			range(v, 'crit')
		else
			out.normals = out.normals + 1
			out.normalSum = out.normalSum + v
			range(v, 'normal')
		end
	end
	for _, s in pairs(gained) do s.chance, s.seen = s.uses / spec.count, nil end
	-- The ends of the damage range, reached on purpose instead of by luck.
	for _, side in ipairs({ 'low', 'high' }) do
		SIM.roll = side
		for _ = 1, 40 do
			local v = shoot()
			if not defer.missed then range(v, defer.crit and 'crit' or 'normal') end
		end
		SIM.roll = 'random'
	end
	-- Harm over time: the server repeats the state's script every `interval` seconds while it lasts.
	out.states = {}
	SIM.onState = nil
	-- State that the skill leaves on the ground. The server reads it once per level, without a caster.
	SIM.area = nil
	if spec.area then pcall(_G[spec.area], spec.lv) end
	if SIM.area then
		local s = SIM.area
		gained.ground = { id = s.id, lv = s.lv, time = s.time, chance = 1, ground = true, own = spec.self or false }
	end
	for _, s in pairs(gained) do
		local rec = SIM.states[s.id]
		SIM.ground = s.ground and s or nil
		if (s.ground or not s.own) and rec.interval > 0 and s.time > 0 then
			restore(defer, d)
			if defer ~= atker then restore(atker, a) end
			hurt, healed = 0, 0
			local pulses = floor(s.time / rec.interval)
			for _ = 1, pulses do callScript(rec.add, defer, s.lv) end
			s.pulses, s.hurt, s.healed = pulses, hurt, healed
		end
		out.states[#out.states + 1] = s
	end
	table.sort(out.states, function(x, y) return x.id < y.id or x.id == y.id and x.own and not y.own end)
	SIM.ground = nil
	defer.watch = nil
	return encode(out)
end

-- Number a script gives for a skill level: SP, cooldown and so on.
function SIM.number(name, ...)
	local f = _G[name]
	if type(f) ~= 'function' then return 'null' end
	SIM.range, SIM.area = nil, nil
	local v = f(...)
	return encode({ value = type(v) == 'number' and v or false, range = SIM.range or false })
end

-- Chance that a script passes on to `Percentage_Random`.
function SIM.rate(name, ...)
	local keep, seen = Percentage_Random, 0
	Percentage_Random = function(r) seen = r return 1 end
	_G[name](...)
	Percentage_Random = keep
	return encode(math.min(seen, 1))
end

-- Gems of the server, with the names of what they raise.
function SIM.gems()
	local names = {}
	for k, v in pairs(_G) do
		if type(k) == 'string' and type(v) == 'number' and string.find(k, '^ITEMATTR_VAL_') and v >= ITEMATTR_VAL_STR and v <= ITEMATTR_VAL_PDEF then
			names[v] = string.sub(k, 14)
		end
	end
	local out = {}
	for i = 1, #GemVar do
		local g = GemVar[i]
		local equip = {}
		for _, t in ipairs(g.Equip) do
			if t == 0 then break end
			equip[#equip + 1] = t
		end
		out[i] = { no = i, id = g.ID, max = g.Level, effect = g.Effect, attr = names[g.Attribute], equip = equip }
	end
	return encode(out)
end

function SIM.forgeable()
	local out = {}
	for i = 0, Item_CanJinglian_Num do out[#out + 1] = Item_CanJinglian_ID[i] end
	return encode(out)
end

-- Bonuses that an item can be found with, as percentages of the table's range. The scripts decide by the
-- way it is found; `usual` ways are monsters and quests, the others are special boxes and exchanges.
local USUAL = { 'MONSTER_BAOLIAO', 'QUEST_AWARD_1', 'QUEST_AWARD_2', 'QUEST_AWARD_3', 'QUEST_AWARD_4', 'QUEST_AWARD_5' }
local SPECIAL = {
	'PLAYER_XSBOX', 'PLAYER_CCFSBOXA', 'PLAYER_CCFSBOXB', 'PLAYER_CCFSBOXC', 'PLAYER_CCFSBOXD', 'PLAYER_CCFSBOXE', 'PLAYER_CCFSBOXF',
	'PLAYER_CCFSBOXG', 'PLAYER_CCFSBOXH', 'PLAYER_CCFSBOXI', 'PLAYER_ZSITEM', 'PLAYER_HSSR', 'PLAYER_HSSRA', 'QUEST_AWARD_GODBOX',
	'QUEST_AWARD_SCBOX', 'QUEST_AWARD_SDJ', 'QUEST_AWARD_RYZ', 'QUEST_AWARD_WZX', 'QUEST_AWARD_RAND',
}
function SIM.rolls(rec, tries)
	local item = SIM.newItem({ rec = rec })
	SIM.holes = rec.holes
	local seen, order, total = {}, {}, 0
	SIM.seed(7)
	local function make(event, usual)
		local r = { Creat_Item(item, rec.type, rec.level, event) }
		if usual then total = total + 1 end
		-- The C++ side reads seven bonuses at most.
		for i = 1, math.min(r[1] or 0, 7) do
			local id, pct = r[i * 2], r[i * 2 + 1]
			if id >= 1 and id <= ITEMATTR_VAL_PDEF and pct >= 0 and pct <= 100 then
				local s = seen[id]
				if not s then
					s = { id = id, min = 100, max = 0, usual = 0, times = 0 }
					seen[id], order[#order + 1] = s, s
				end
				s.min, s.max = math.min(s.min, pct), math.max(s.max, pct)
				if usual then s.usual, s.times = math.max(s.usual, pct), s.times + 1 end
			end
		end
	end
	for group, events in ipairs({ USUAL, SPECIAL }) do
		for _, name in ipairs(events) do
			for _ = 1, tries do make(_G[name], group == 1) end
			-- The lowest draw gives the best quality and the most bonuses, the highest draw the opposite.
			for _, side in ipairs({ 'low', 'high' }) do
				SIM.roll = side
				make(_G[name], group == 1)
				SIM.roll = 'random'
			end
		end
	end
	-- Quality is drawn the same way for every bonus that is not on all drops.
	local top, best = 0, 0
	for _, s in ipairs(order) do
		s.always = s.times == total
		if not s.always then top, best = math.max(top, s.usual), math.max(best, s.max) end
	end
	for _, s in ipairs(order) do
		if not s.always then s.usual, s.max, s.min = s.times > 0 and top or 0, best, 10 end
	end
	return encode(order)
end

-- The client's script decides which glow three gem types make.
function SIM.loadClient(name)
	local env = setmetatable({}, { __index = _G })
	local text = SIM.files[name]
	local chunk
	if setfenv then chunk = setfenv(assert(loadstring(text)), env) else chunk = assert(load(text, '@' .. name, 't', env)) end
	pcall(chunk)
	SIM.client = env
end
function SIM.glow(a, b, c)
	local v = SIM.client.Item_Stoneeffect(a, b, c)
	return encode(type(v) == 'number' and v or 0)
end
