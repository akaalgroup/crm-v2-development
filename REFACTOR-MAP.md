# REFACTOR-MAP

Generated from the AST of the original `index.html` (Version 11, 2,966 lines). Every top-level function and variable of the old single `(function(){ … })()` script is listed with the module that now owns it.
Original line = line in the old `index.html`.

## How the old code became modules
- **Functions** (491) → `export function` in their module; imported where used.
- **Constants** (94 pure literals: colour maps, regexes, label tables) → `export const`.
- **Mutable state** (137 variables such as `leads`, `me`, `notesAll`, `isAdmin`) → properties of one shared object `AG` in `src/js/state.js` (`AG.leads`, `AG.me` …). ES modules cannot reassign each other's variables, so this is the safe replacement for the old closure variables.
- **`$`** helper → `export function $` in `utils.js`.
- **Start-up statements** (event listeners, `setInterval`, initial `render()` …): each former top-level statement now sits in an `init()` function of its module; `src/boot.js` calls them in the **exact original order**.
- **Re-assigned function `loadNotes`** (3 modules wrap it at start-up) → kept as `AG.loadNotes`, so the wrapping chain still works.
- **Duplicate `dkey`**: the original defined it twice (`index.html:937` zero-padded, `:1839` not). The second always won, so only the second is kept (behaviour unchanged). *Known bug, not fixed in this step*: see AUDIT N5.

## Module summary
| Module | Functions | Constants | State vars | Role |
|---|---|---|---|---|
| `ai` | 42 | 20 | 13 | AI tools, auto-stage box, intent detection, service requests |
| `auth` | 5 | 1 | 1 | Login, logout, idle timeout, app start / boot |
| `components/forms` | 4 | 0 | 0 | Composer / form helpers |
| `components/header` | 2 | 0 | 0 | Clock, title |
| `components/modal` | 4 | 0 | 0 | Confirm dialog, dismissible info boxes |
| `components/sidebar` | 2 | 0 | 0 | Side panel open/close |
| `components/tables` | 2 | 0 | 0 | CSV export |
| `components/toast` | 1 | 0 | 0 | Toast messages |
| `dashboard` | 28 | 4 | 11 | Board, KPI, cards, drag & drop |
| `documents` | 16 | 1 | 5 | Passport / document data |
| `employees` | 39 | 3 | 23 | Online status, work time, performance, holidays, team chat, team admin |
| `leads` | 41 | 2 | 1 | Lead helpers, form, detail view, notes, CSV, status logic |
| `navigation` | 5 | 0 | 0 | Views, nav, list and detail event wiring |
| `notifications` | 16 | 1 | 8 | Notification stack, reminders, bell, recycle bin |
| `payments` | 22 | 2 | 6 | Payment receipts |
| `reports` | 6 | 1 | 0 | Charts and period statistics |
| `services/api` | 19 | 4 | 10 | Data loading, mapping, realtime, polling |
| `services/logger` | 2 | 0 | 0 | Latency log, DB error text |
| `services/permissions` | 1 | 0 | 0 | Role helper |
| `services/storage` | 6 | 0 | 0 | localStorage + Supabase Storage image helpers |
| `services/supabase` | 0 | 2 | 0 | Supabase URL / anon key (from Vite env) |
| `settings` | 21 | 3 | 10 | Layout customise, themes, board/stage configuration |
| `ticketing` | 138 | 36 | 18 | Ticket PDF reader, Daily Ticket Register, void alarms, quick quote, PNR / GDS formatter, activity drawer |
| `utils` | 9 | 7 | 13 | DOM helper `$`, escaping, dates, small helpers |
| `vault` | 7 | 3 | 2 | Vault items |
| `whatsapp` | 48 | 3 | 15 | WhatsApp inbox side panel, rich chat, composer, media, quick replies |
| `zadarma` | 6 | 1 | 1 | Zadarma call cards |

## Function → module map

### `src/js/ai.js`
- **Functions:** `asBox` (l.1256), `asAct` (l.1260), `stm` (l.1304), `aiOpen` (l.1305), `aiLog` (l.1306), `bfLoad` (l.1316), `ixNorm` (l.2158), `ixRx` (l.2159), `ixNeg` (l.2185), `ixFind` (l.2189), `ixDetect` (l.2193), `ixW` (l.2197), `ixLang` (l.2203), `msgLang` (l.2214), `lgOf` (l.2215), `ixLead` (l.2219), `demandOf` (l.2220), `ixWho` (l.2226), `ixSet` (l.2230), `ixStage` (l.2237), `ixRep` (l.2239), `ixTxt` (l.2240), `ixScan` (l.2241), `ixAuto` (l.2247), `aiOf` (l.2259), `ixCard` (l.2260), `ixM` (l.2262), `ixChips` (l.2263), `ixSel` (l.2264), `ixBar` (l.2265), `ixPop` (l.2267), `ixPopX` (l.2270), `ixMean` (l.2277), `ixLine` (l.2281), `ixTrans` (l.2288), `ixBox` (l.2301), `svMap` (l.2310), `svcAt` (l.2315), `svcOf` (l.2318), `svStrip` (l.2326), `svBox` (l.2328), `ixClick` (l.2329)
- **Constants:** `STN`, `IXP`, `TRS`, `TRY`, `IXK`, `IXST`, `IXBK`, `LGN`, `IXL`, `IXNEG`, `IXSC`, `AIK`, `IXT`, `IXNT`, `SVRX`, `VIRX`, `TPRX`, `SVKS`, `SVQ`, `SVN`
- **State (declared here, stored in `AG`):** `AG.bfRows`, `AG.LGC`, `AG.LGM`, `AG.LGMN`, `AG.IXN`, `AG.IXIT`, `AG.IXEN`, `AG.IXPA`, `AG.IXHI`, `AG.IXIN`, `AG.SVK`, `AG.SVC`, `AG._ln2`

### `src/js/auth.js`
- **Functions:** `idleChk` (l.1200), `showApp` (l.2942), `reset` (l.2943), `bye` (l.2944), `start` (l.2945)
- **Constants:** `IDLE_MS`
- **State (declared here, stored in `AG`):** `AG.idleWarn`

### `src/js/components/forms.js`
- **Functions:** `toEm` (l.1054), `spGrow` (l.1265), `fixPhone` (l.1688), `fmtWrap` (l.2769)

### `src/js/components/header.js`
- **Functions:** `clkR` (l.1093), `titleR` (l.1349)

### `src/js/components/modal.js`
- **Functions:** `ask` (l.929), `disH` (l.1882), `dsx` (l.1883), `dismissBox` (l.1885)

### `src/js/components/sidebar.js`
- **Functions:** `openSide` (l.1842), `closeSide` (l.1846)

### `src/js/components/tables.js`
- **Functions:** `csv` (l.1084), `regCsv` (l.2626)

### `src/js/components/toast.js`
- **Functions:** `toast` (l.928)

### `src/js/dashboard.js`
- **Functions:** `isPin` (l.1690), `togglePin` (l.1691), `actSort` (l.1694), `seenMap` (l.1697), `markSeen` (l.1698), `unread` (l.1699), `unread_old` (l.1700), `lastMsg` (l.1701), `shortT` (l.1702), `thrReset` (l.1704), `thrOf` (l.1705), `urgOf` (l.1710), `sigOf` (l.1716), `ttlF` (l.1724), `fmtW` (l.1725), `waitOf` (l.1726), `winLeft` (l.1727), `isRed` (l.1728), `bcard` (l.1729), `kpiHit` (l.1768), `kpiR` (l.1771), `qWa` (l.1777), `qCalls` (l.1778), `boardR` (l.1782), `wsFit` (l.1811), `wsLater` (l.1813), `kpiApply` (l.1815), `moveTo` (l.1822)
- **Constants:** `BUY`, `TRV`, `MONS`, `CSYM`
- **State (declared here, stored in `AG`):** `AG.THR`, `AG.SIG`, `AG.bF`, `AG.bStaff`, `AG.bTab`, `AG.bQ`, `AG.LW`, `AG.kpiHid`, `AG._kh`, `AG.wsT`, `AG.dragId`

### `src/js/documents.js`
- **Functions:** `mapDoc` (l.1905), `loadDocs` (l.1906), `rtDoc` (l.1907), `pdWarn` (l.1911), `pdBadge` (l.1912), `gdsDate` (l.1913), `niceDate` (l.1914), `pdGds` (l.1915), `docsFor` (l.1917), `pdBox` (l.1920), `toolCall` (l.1926), `toolErr` (l.1927), `pdOpen` (l.1928), `pdR` (l.1929), `pdExtract` (l.1935), `pdSave` (l.1938)
- **Constants:** `DOCCOLS`
- **State (declared here, stored in `AG`):** `AG.docs`, `AG.pdLead`, `AG.pdEdit`, `AG.pdBusy`, `AG.pdExp`

### `src/js/employees.js`
- **Functions:** `isOn` (l.1167), `presLoad` (l.1168), `presNew` (l.1172), `presSub` (l.1175), `presFail` (l.1176), `presPing` (l.1177), `fmtH` (l.1181), `romeDay` (l.1182), `workR` (l.1183), `workOpen` (l.1191), `pD` (l.1208), `iso` (l.1209), `pfRange` (l.1210), `pfR` (l.1213), `holLoad` (l.1222), `holOn` (l.1223), `onLeave` (l.1224), `wkR2` (l.1225), `holName` (l.1226), `holR` (l.1227), `easter` (l.1238), `itHols` (l.1239), `pfTabSet` (l.1240), `pfOpen` (l.1241), `tcKey` (l.1391), `tcT` (l.1392), `tcLoad` (l.1393), `tcUnN` (l.1398), `tcUn` (l.1399), `tcMark` (l.1400), `tcToggle` (l.1401), `tcApply` (l.1404), `tcDrag` (l.1407), `tcLayR` (l.1421), `tcDot` (l.1426), `tcPeople` (l.1427), `tcR` (l.1428), `tcSend` (l.1442), `teamR` (l.1578)
- **Constants:** `onlTold`, `TCL`, `TCLN`
- **State (declared here, stored in `AG`):** `AG.onl`, `AG.lastPing`, `AG.lastAct`, `AG.wkRows`, `AG.onlInit`, `AG.prCh`, `AG.presErr`, `AG.presMsg`, `AG.presOk`, `AG.hols`, `AG.pfWork`, `AG.calY`, `AG.calM`, `AG.pfTab`, `AG.tcOpen`, `AG.tcMsgs`, `AG.tcCh`, `AG.tcCur`, `AG.tcLast`, `AG.tcSeen`, `AG.tcInit`, `AG.tcG`, `AG.tcLay`

### `src/js/leads.js`
- **Functions:** `badge` (l.898), `hidden` (l.899), `done` (l.900), `ckey` (l.901), `buildC` (l.902), `cstat` (l.903), `rstyle` (l.904), `rbadge` (l.905), `crow` (l.906), `steps` (l.907), `hist` (l.909), `nextBox` (l.913), `cbanner` (l.966), `stampSt` (l.969), `notesOf` (l.970), `pvh` (l.971), `fpv` (l.972), `setPend` (l.973), `shrink` (l.974), `pushNote` (l.982), `setSt` (l.987), `setClosed` (l.995), `openView` (l.999), `bub` (l.1000), `renderView` (l.1003), `ntime` (l.1016), `nb` (l.1017), `addNote` (l.1021), `delNote` (l.1022), `delNote2` (l.1023), `render` (l.1027), `matchF` (l.1028), `render0` (l.1033), `openForm` (l.1046), `lid` (l.1055), `asgId` (l.1056), `asgName` (l.1057), `save` (l.1058), `del` (l.1077), `del2` (l.1079), `uuid` (l.1083)
- **Constants:** `ICO`, `imgc`
- **State (declared here, stored in `AG`):** `AG.view`

### `src/js/navigation.js`
- **Functions:** `setView` (l.1483), `syncChips` (l.1486), `navGo` (l.1487), `tlLabel` (l.1507), `viewAct` (l.1517)

### `src/js/notifications.js`
- **Functions:** `beep` (l.1343), `pushNtf` (l.1344), `rmNtf` (l.1346), `ntfR` (l.1347), `waAlerts` (l.1350), `sndR` (l.1354), `unreadN` (l.1357), `waitingReply` (l.1358), `attnR` (l.1359), `remLeft` (l.1380), `remCheck` (l.1381), `loadNotif` (l.1595), `notifR` (l.1602), `logR` (l.1611), `binCount` (l.1614), `binR` (l.1615)
- **Constants:** `ACT`
- **State (declared here, stored in `AG`):** `AG.ntfs`, `AG.sndOn`, `AG.seenN`, `AG.onlyMine`, `AG.tcTotal`, `AG.remK`, `AG.nots`, `AG.nseen`

### `src/js/payments.js`
- **Functions:** `prDay` (l.2646), `prM` (l.2647), `prSum` (l.2648), `prInit` (l.2649), `prRow` (l.2650), `prPend` (l.2651), `prBadge` (l.2652), `prRev` (l.2653), `prOpen` (l.2654), `prToggle` (l.2655), `prLoad` (l.2656), `prCfgLoad` (l.2659), `prWarn` (l.2660), `prDraw` (l.2661), `prPrev` (l.2671), `prRvBox` (l.2679), `prSigned` (l.2683), `prFile` (l.2684), `prLeadOf` (l.2687), `prUpd` (l.2688), `prClick` (l.2689), `prChange` (l.2703)
- **Constants:** `PRURL`, `PRBANKS`
- **State (declared here, stored in `AG`):** `AG.PR`, `AG.PRV`, `AG.PRB`, `AG.PRSEL`, `AG.PRBASE`, `AG.PRCFG`

### `src/js/reports.js`
- **Functions:** `p2` (l.939), `pset` (l.940), `evt` (l.941), `subR` (l.942), `chartR` (l.943), `perf` (l.960)
- **Constants:** `MN`

### `src/js/services/api.js`
- **Functions:** `mapLead` (l.1536), `mapNote` (l.1537), `strip` (l.1538), `fetchAll` (l.1541), `loadLeads` (l.1545), `loadNotes` (l.1546), `rtNote` (l.1548), `rtLead` (l.1556), `loadProfiles` (l.1562), `loadFin` (l.1563), `later` (l.1564), `ok` (l.1565), `makeColl` (l.1566), `makeNotes` (l.1570), `pfmt` (l.1572), `finBlock` (l.1573), `saveFin` (l.1575), `subscribe` (l.1622), `pollNow` (l.1626)
- **Constants:** `tmr`, `LEADCOLS`, `NOTECOLS`, `LAT`
- **State (declared here, stored in `AG`):** `AG.sb`, `AG.profile`, `AG.myName`, `AG.pls`, `AG.fin`, `AG.rt`, `AG.rtOk`, `AG.rtSeen`, `AG.lastFull`, `AG.pollT`

### `src/js/services/logger.js`
- **Functions:** `dbErr` (l.1535), `lat` (l.1543)

### `src/js/services/permissions.js`
- **Functions:** `adm` (l.893)

### `src/js/services/storage.js`
- **Functions:** `lsLoad` (l.889), `lsSave` (l.890), `lsg` (l.935), `d2b` (l.976), `upImg` (l.977), `signImgs` (l.980)

### `src/js/services/supabase.js`
- **Constants:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`

### `src/js/settings.js`
- **Functions:** `laySave` (l.1109), `layOrder` (l.1110), `bname` (l.1111), `ebarR` (l.1112), `layApplyBoard` (l.1117), `layApplyKpi` (l.1123), `layReorder` (l.1127), `layResize` (l.1133), `layToggle` (l.1137), `layAct` (l.1138), `themeR` (l.1152), `cfgClean` (l.1636), `defCols` (l.1639), `curCols` (l.1640), `applyCfg` (l.1643), `cfgLoad` (l.1651), `bcOpen` (l.1657), `bcR` (l.1658), `bcAdd` (l.1665), `initials` (l.1683), `colOf` (l.1684)
- **Constants:** `CFGK`, `BCSUG`, `BCLR`
- **State (declared here, stored in `AG`):** `AG.LAY`, `AG.layEdit`, `AG._l`, `AG.BCOL_DEF`, `AG.CFG`, `AG.cfgStyle`, `AG.cfgAt`, `AG._c`, `AG.bcDraft`, `AG.BCOL`

### `src/js/ticketing.js`
- **Functions:** `evRow` (l.1952), `evLog` (l.1953), `evSent` (l.1954), `evScan` (l.1957), `ghostOf` (l.1966), `nfuOf` (l.1969), `sfText` (l.1970), `sfBox` (l.1975), `sfAct` (l.1978), `piOf` (l.1985), `piBox` (l.1992), `piAct` (l.1998), `gistOf` (l.2006), `loadVtr` (l.2012), `vtGo` (l.2013), `gistH` (l.2017), `gistH0` (l.2018), `qCity` (l.2033), `qbGds` (l.2035), `qbVal` (l.2043), `qbRead` (l.2046), `qbPax` (l.2049), `qbShow` (l.2051), `qbTog` (l.2053), `qbDates` (l.2055), `qbPrice` (l.2057), `qbMsg` (l.2059), `isQuoteTx` (l.2063), `qbHtml` (l.2064), `qbPv` (l.2070), `qbAuto` (l.2071), `qbToggle` (l.2077), `qbAct` (l.2079), `alCat` (l.2090), `alOpen` (l.2091), `alLoad` (l.2092), `alR` (l.2094), `pnrTime` (l.2110), `parsePnr` (l.2113), `formatPnrMessage` (l.2133), `pnrApply` (l.2141), `pfToggle` (l.2148), `pfAct` (l.2150), `tkIs` (l.2354), `tkIsPdf` (l.2355), `tkLoadPdfJs` (l.2357), `tkPdfText` (l.2362), `tkPnr` (l.2369), `tkClean` (l.2371), `tkNameOk` (l.2374), `tkNames` (l.2375), `tkRoute` (l.2390), `tkCons` (l.2395), `tkAir` (l.2397), `tkAirline` (l.2398), `tkFile` (l.2401), `tkIso` (l.2404), `tkDateIn` (l.2405), `tkIssueDates` (l.2412), `tkFmtD` (l.2414), `tkParse` (l.2415), `tkNote` (l.2424), `tkNotes` (l.2426), `tkApply` (l.2429), `tkNorm` (l.2433), `tkNoteFn` (l.2434), `tkRegister` (l.2436), `tkNear` (l.2456), `tkDisSet` (l.2460), `tkAdmit` (l.2462), `tkPendDraw` (l.2466), `tkLook` (l.2472), `tkManual` (l.2475), `tkFinish` (l.2476), `tkQuote` (l.2481), `tkDecide` (l.2482), `tkScan` (l.2488), `vNow` (l.2506), `dayK` (l.2507), `hmS` (l.2508), `uid_` (l.2509), `regIndex` (l.2510), `regCache` (l.2512), `regCacheLoad` (l.2513), `regFail` (l.2514), `regRow` (l.2515), `regOptErr` (l.2517), `regStrip` (l.2518), `regSend` (l.2519), `regDbUpd` (l.2521), `regLoad` (l.2522), `regInfo` (l.2527), `regPseudo` (l.2534), `regPayOf` (l.2535), `regCapture` (l.2536), `regCaptureChat` (l.2540), `regScan` (l.2546), `regUpd` (l.2549), `regEdit` (l.2552), `regPay` (l.2556), `regVoidMark` (l.2558), `regVoided` (l.2561), `regBack` (l.2564), `regDel` (l.2565), `regAddManual` (l.2568), `regAct` (l.2575), `regPayBtns` (l.2581), `regBox` (l.2582), `regDay` (l.2589), `regDrawSoon` (l.2590), `regBadge` (l.2591), `regSum` (l.2594), `regProfit` (l.2595), `regProfCell` (l.2596), `regNet` (l.2597), `regMoney` (l.2598), `regConsList` (l.2599), `regCnt` (l.2600), `regDraw` (l.2603), `regR` (l.2618), `regOpen` (l.2619), `regTxt` (l.2620), `regAddRead` (l.2629), `rgxRead` (l.2631), `rgxRow` (l.2632), `rgxGo` (l.2633), `rgxCommon` (l.2634), `regToggle` (l.2804), `vPend` (l.2808), `vPill` (l.2809), `vBeep` (l.2812), `vLeftMs` (l.2815), `vCdTxt` (l.2816), `vRender` (l.2817), `vClose` (l.2821), `vTick` (l.2822), `gdOpen` (l.2843), `gdMark` (l.2849)
- **Constants:** `EVSEEN`, `GHST`, `PIST`, `GMON`, `VTR`, `VTRY`, `VTE`, `QB`, `QBLAST`, `QCITY`, `QAIRC`, `QBAGS`, `PNR_MON`, `TKP`, `TKA`, `TKY`, `TKN`, `TKTITLE`, `TKSTOP`, `TKHEAD`, `TKPTC`, `TKMON`, `TKN_`, `TKD`, `TKU`, `TKL`, `TKNEAR`, `TKBADF`, `TKM`, `TKS`, `TKPEND`, `VFAKE`, `RGPAYS`, `REGOPT`, `RGXF`, `RGXK`
- **State (declared here, stored in `AG`):** `AG.VTOFF`, `AG.QBT`, `AG.ALG`, `AG._ln0`, `AG.PDFJS`, `AG.TKDIS`, `AG.REG`, `AG.REGBY`, `AG.REGPAY`, `AG.REGREADY`, `AG.REGERR`, `AG.REGWARN`, `AG.VA`, `AG.VAC`, `AG.RGADD`, `AG._rgs`, `AG._ln1`, `AG.gdLead`

### `src/js/utils.js`
- **Functions:** `$` (l.885), `esc` (l.887), `today` (l.888), `ns` (l.891), `sc` (l.892), `isrc` (l.894), `openUrl` (l.930), `waOpen` (l.931), `staffList` (l.936)
- **Constants:** `LK`, `usr`, `open`, `pend`, `STS`, `RC`, `SC`
- **State (declared here, stored in `AG`):** `AG.leads`, `AG.coll`, `AG.editId`, `AG.me`, `AG.names`, `AG.ncoll`, `AG.notesAll`, `AG.viewId`, `AG.isAdmin`, `AG.cdId`, `AG.cmap`, `AG.askCb`, `AG.tt`

### `src/js/vault.js`
- **Functions:** `vaultLoad` (l.1454), `copyTx` (l.1455), `fbCopy` (l.1456), `vaultR` (l.1457), `vcard` (l.1461), `vaultOpen` (l.1466), `vaultSave` (l.1471)
- **Constants:** `VK`, `VF`, `vShown`
- **State (declared here, stored in `AG`):** `AG.vItems`, `AG.vEdit`

### `src/js/whatsapp.js`
- **Functions:** `qrLoad` (l.1100), `qrR` (l.1101), `qrUse` (l.1102), `dlUrl` (l.1269), `mediaH` (l.1270), `locH` (l.1279), `mtx` (l.1288), `lbRot` (l.1298), `waWin` (l.1835), `avc` (l.1837), `cav` (l.1838), `dkey` (l.1839), `dlabel` (l.1840), `hm` (l.1841), `spR` (l.1847), `tickH` (l.1879), `fuBox` (l.1886), `fuCall` (l.1892), `fuClear` (l.1893), `fuAct` (l.1894), `waFmt` (l.2725), `waSnip` (l.2732), `quoteH` (l.2733), `rxH` (l.2737), `actH` (l.2738), `waKind` (l.2739), `fixMime` (l.2740), `waFileOk` (l.2742), `rqDraw` (l.2748), `waAct` (l.2749), `rxOpen` (l.2753), `sendReact` (l.2757), `popClose` (l.2765), `emoDraw` (l.2766), `emoAct` (l.2767), `emoPut` (l.2768), `loadJs` (l.2773), `mp3Encode` (l.2774), `waAudioFile` (l.2778), `recStart` (l.2782), `recDone` (l.2785), `recFinish` (l.2786), `recDraw` (l.2790), `tplAct` (l.2793), `tmpRefresh` (l.2869), `sendWa` (l.2870), `sendLoc` (l.2879), `runSend` (l.2883)
- **Constants:** `AVC`, `REC`, `EMO`
- **State (declared here, stored in `AG`):** `AG.qrs`, `AG.lbPath`, `AG.lbLead`, `AG.lbDeg`, `AG.spId`, `AG.spCnt`, `AG.spMode`, `AG.waFile`, `AG.DIS`, `AG.ZR`, `AG.EMOG`, `AG.tmpN`, `AG.ENT_COARSE`, `AG.ENT_W`, `AG.ENT_N`

### `src/js/zadarma.js`
- **Functions:** `zdApi` (l.2709), `zdInit` (l.2711), `zdReset` (l.2713), `zdLoad` (l.2714), `zdDur` (l.2715), `zdCard` (l.2716)
- **Constants:** `ZDS`
- **State (declared here, stored in `AG`):** `AG.ZDC`

## Dependency map (module → modules it imports)
| Module | Imports from |
|---|---|
| `ai` | `components/forms`, `components/modal`, `components/toast`, `dashboard`, `documents`, `leads`, `services/api`, `services/storage`, `ticketing`, `utils`, `whatsapp` |
| `auth` | `components/forms`, `components/sidebar`, `components/toast`, `documents`, `employees`, `leads`, `navigation`, `notifications`, `payments`, `services/api`, `services/supabase`, `settings`, `utils`, `zadarma` |
| `components/forms` | `services/storage`, `utils` |
| `components/header` | `utils` |
| `components/modal` | `utils`, `whatsapp` |
| `components/sidebar` | `dashboard`, `leads`, `utils`, `whatsapp` |
| `components/tables` | `leads`, `ticketing` |
| `components/toast` | `utils` |
| `dashboard` | `ai`, `components/sidebar`, `components/toast`, `documents`, `leads`, `navigation`, `notifications`, `services/storage`, `settings`, `ticketing`, `utils`, `whatsapp` |
| `documents` | `components/modal`, `components/toast`, `leads`, `reports`, `services/api`, `services/storage`, `utils`, `vault` |
| `employees` | `components/forms`, `components/header`, `components/modal`, `components/toast`, `leads`, `notifications`, `services/api`, `services/storage`, `utils`, `whatsapp` |
| `leads` | `components/forms`, `components/modal`, `components/tables`, `components/toast`, `dashboard`, `navigation`, `notifications`, `reports`, `services/api`, `services/permissions`, `services/storage`, `ticketing`, `utils`, `whatsapp` |
| `navigation` | `components/sidebar`, `employees`, `leads`, `notifications`, `reports`, `services/api`, `utils`, `vault` |
| `notifications` | `ai`, `components/header`, `components/modal`, `components/sidebar`, `components/toast`, `dashboard`, `employees`, `leads`, `navigation`, `services/api`, `services/storage`, `ticketing`, `utils` |
| `payments` | `ai`, `components/sidebar`, `components/toast`, `ticketing`, `utils`, `whatsapp` |
| `reports` | `leads`, `utils`, `whatsapp` |
| `services/api` | `components/toast`, `documents`, `employees`, `leads`, `notifications`, `services/logger`, `services/storage`, `settings`, `ticketing`, `utils` |
| `services/logger` | `services/api` |
| `services/storage` | `leads`, `utils` |
| `settings` | `ai`, `components/modal`, `components/toast`, `leads`, `navigation`, `services/api`, `services/storage`, `utils` |
| `ticketing` | `ai`, `components/forms`, `components/modal`, `components/sidebar`, `components/tables`, `components/toast`, `dashboard`, `documents`, `leads`, `notifications`, `payments`, `services/storage`, `utils`, `vault`, `whatsapp` |
| `utils` | `components/modal`, `leads`, `services/storage` |
| `vault` | `components/modal`, `components/toast`, `utils` |
| `whatsapp` | `ai`, `components/forms`, `components/header`, `components/modal`, `components/sidebar`, `components/toast`, `dashboard`, `documents`, `leads`, `navigation`, `services/api`, `services/logger`, `services/permissions`, `services/storage`, `settings`, `ticketing`, `utils`, `vault`, `zadarma` |
| `zadarma` | `components/toast`, `leads`, `utils`, `whatsapp` |

## Circular imports (rule 14) – honest result
The original is one 490-function closure whose parts call each other freely (for example `render()` ↔ board ↔ chat ↔ ticketing). Splitting it into modules without changing behaviour therefore produces **import cycles**. Found 1 cycle group(s):

- `ai` ↔ `components/forms` ↔ `components/header` ↔ `components/modal` ↔ `components/sidebar` ↔ `components/tables` ↔ `components/toast` ↔ `dashboard` ↔ `documents` ↔ `employees` ↔ `leads` ↔ `navigation` ↔ `notifications` ↔ `payments` ↔ `reports` ↔ `services/api` ↔ `services/logger` ↔ `services/storage` ↔ `settings` ↔ `ticketing` ↔ `utils` ↔ `vault` ↔ `whatsapp` ↔ `zadarma`

These cycles are **safe at runtime** because: modules contain only function / constant declarations at load time, no module calls another module while loading, and all start-up work happens later in `boot()`. They are verified by the browser tests. Removing them completely needs a real redesign (an event bus or dependency injection), which would change behaviour and is proposed as a later phase, not done here.

Total import edges: 176.
