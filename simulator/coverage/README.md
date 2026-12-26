# Asset coverage

Written by `npm run convert -- --coverage`. Every row of the item table is listed in [items.csv](items.csv) with its status and the reason
when something is missing.

| Items | In the table | Converted | Partly | No preview |
| --- | ---: | ---: | ---: | ---: |
| equipment | 2463 | 2382 | 35 | 46 |
| hair | 234 | 217 | 0 | 17 |
| gem | 55 | 55 | 0 | 0 |

"Partly" means that at least one character has a working model, but a model or picture is missing or unreadable for another
one. "No preview" means that the client has no usable model; the item still has its stats and icon in the simulator.

| Left out of the first version | Items |
| --- | ---: |
| other | 3463 |
| pet | 49 |
| ship part | 57 |
| mount | 16 |

| Other assets | Converted | Referred to by the tables |
| --- | ---: | ---: |
| Character models (all parts, monsters included) | 2430 | 2474 |
| Weapon and shield models | 699 | 705 |
| Effects | 892 | 951 |
| Icons of the listed items | 2480 | 2752 |
| Monsters with a 3D model | 1298 | 1298 |

Effects that the client's table names but does not contain: 01000017.par, 01020030.par, 01020045.par, 01020046.par, 01020047.par, 01020048.par, 4103_2.par, 4106_2.par, 4109_2.par, angeldlts.par, angellts.par, angelqts.par, angelzts.par, angelzzts.par, anwing3b.par, anwing3r.par, bmtitle08.par, dbzaura.par, eidolon1.par, eidolon2.par, eidolon3.par, fcring.par, fjlaiao1.par, fjldiao1.par, fjlsiao1.par, fjlxia01.par, fjlyiao1.par, huoju.par, hymffx.par, ilcb.par, ispkmod.par, jlcb.par, klcb.par, llcb.par, mlcb.par, pettor01.par, pettor02.par, pettor03.par, pettor04.par, pettor05.par, pettor06.par, pettor07.par, pettor08.par, pettor09.par, pettor10.par, pettor11.par, pettor12.par, poxuec.par, ragetest.par, rhlgua.par, shihuns.par, ssjj.par, swordlightj.par, title00.par, title01.par, title02.par, vipneck.par, vln1.par, zhizhen.par.
