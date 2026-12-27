//#region ../shared/src/athlete-search.ts
var ATHLETE_SEARCH_SORTS = [
	"name",
	"sponsored",
	"soonest",
	"trust",
	"finish"
];
var ATHLETE_SEARCH_DIRS = ["asc", "desc"];
var ATHLETE_SEARCH_GENDERS = [
	"men",
	"women",
	"mixed"
];
var ATHLETE_SEARCH_RACE_WITHIN_DAYS = [30, 90];
function defaultDirFor(sort) {
	if (sort === "sponsored" || sort === "trust") return "desc";
	return "asc";
}
var RACE_DIVISIONS = [
	"SINGLE_OPEN_MEN",
	"SINGLE_OPEN_WOMEN",
	"SINGLE_PRO_MEN",
	"SINGLE_PRO_WOMEN",
	"DOUBLES_OPEN_MEN",
	"DOUBLES_OPEN_WOMEN",
	"DOUBLES_OPEN_MIXED",
	"DOUBLES_PRO_MEN",
	"DOUBLES_PRO_WOMEN",
	"RELAY_MEN",
	"RELAY_WOMEN",
	"RELAY_MIXED"
];
var ATHLETE_SEARCH_TRUST_BANDS = [
	"low",
	"building",
	"good",
	"excellent"
];
//#endregion
export { ATHLETE_SEARCH_TRUST_BANDS as a, ATHLETE_SEARCH_SORTS as i, ATHLETE_SEARCH_GENDERS as n, RACE_DIVISIONS as o, ATHLETE_SEARCH_RACE_WITHIN_DAYS as r, defaultDirFor as s, ATHLETE_SEARCH_DIRS as t };

//# sourceMappingURL=athlete-search.js.map