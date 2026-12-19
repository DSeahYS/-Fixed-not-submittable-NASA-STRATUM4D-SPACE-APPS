export type Locale = 'en' | 'zh-TW' | 'ja' | 'de' | 'fr';

export interface LocaleOption {
  code: Locale;
  label: string;
}

export const LOCALE_OPTIONS: LocaleOption[] = [
  { code: 'en', label: 'English' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'ja', label: '日本語' },
  { code: 'de', label: 'Deutsch' },
  { code: 'fr', label: 'Français' },
];

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'zh-TW' || value === 'ja' || value === 'de' || value === 'fr';
}

export interface TranslationDict {
  // Header
  'header.searchPlaceholder': string;
  'header.searchAria': string;
  'header.viewGroupAria': string;
  'header.view3D': string;
  'header.view3DTitle': string;
  'header.view2D': string;
  'header.view2DTitle': string;
  'header.importCsv': string;
  'header.importCsvTitle': string;
  'header.learn': string;
  'header.tools': string;
  'header.navAria': string;
  'header.share': string;
  'header.shareTitle': string;
  'header.lightTheme': string;
  'header.darkTheme': string;
  'header.languageLabel': string;

  // LeftPanel
  'left.title': string;
  'left.hidePanel': string;
  'left.variable': string;
  'left.colorBasinsBy': string;
  'left.overlayLabel': string;
  'left.showImagery': string;
  'left.hideImagery': string;
  'left.overlayNone': string;
  'left.imageryPaused': string;
  'left.removeImageLayer': string;
  'left.legend': string;
  'left.mapKey': string;
  'left.regions': string;
  'left.searchRegions': string;
  'left.searchPlaceholder': string;
  'left.filterGroupAria': string;
  'left.all': string;
  'left.significant': string;
  'left.strong': string;
  'left.disputed': string;
  'left.flagships': string;
  'left.flagshipBadge': string;
  'left.drying': string;
  'left.wetting': string;
  'left.negative': string;
  'left.positive': string;
  'left.notSignificant': string;
  'left.loading': string;
  'left.noRegionsMatch': string;
  'left.clearFilters': string;
  'left.showAllRegions': string;
  'left.sigCount': string;
  'left.pairedRegions': string;
  'left.modeTrend': string;
  'left.modeConsensus': string;
  'left.modeJplCsr': string;
  'left.modeDriver': string;
  'left.modeToe': string;
  'left.modeRegime': string;
  'left.modeDescTrend': string;
  'left.modeDescConsensus': string;
  'left.modeDescJplCsr': string;
  'left.modeDescDriver': string;
  'left.modeDescToe': string;
  'left.modeDescRegime': string;
  'left.legendAgreeSig': string;
  'left.legendMethodsDisagree': string;
  'left.legendAgreeNs': string;
  'left.legendAgree': string;
  'left.legendDiverge': string;
  'left.legendUnavailable': string;
  'left.legendDriverEnso': string;
  'left.legendDriverIod': string;
  'left.legendDriverNao': string;
  'left.legendNoStrongDriver': string;
  'left.legendToeEmerged': string;
  'left.legendToeNearTerm': string;
  'left.legendToeLongTerm': string;
  'left.legendRegimeStep': string;
  'left.legendRegimeQuad': string;
  'left.legendRegimeLinear': string;
  'left.legendRegimeNull': string;
  'left.varTws': string;
  'left.varPrecip': string;
  'left.varTemp': string;
  'left.varSoil': string;
  'left.varEt': string;
  'left.varRunoff': string;
  'left.varNdvi': string;
  'left.varNo2': string;

  // Timeline
  'timeline.label': string;
  'timeline.observed': string;
  'timeline.projected': string;
  'timeline.play': string;
  'timeline.pause': string;
  'timeline.reset': string;
  'timeline.year': string;
  'timeline.speedAria': string;

  // WelcomeCard
  'welcome.title': string;
  'welcome.intro': string;
  'welcome.primaryCta': string;
  'welcome.secondaryCta': string;
  'welcome.dismissCta': string;
  'welcome.closeAria': string;

  // AnswerPanel & right dock
  'answer.trendSummaryAria': string;
  'answer.what': string;
  'answer.where': string;
  'answer.howMuch': string;
  'answer.significant': string;
  'answer.flyTo': string;
  'answer.noTrend': string;
  'answer.yes': string;
  'answer.notYet': string;
  'answer.agreeSig': string;
  'answer.agreeNs': string;
  'answer.methodsDisagree': string;
  'answer.jplCsrAgree': string;
  'answer.jplCsrDiverge': string;
  'answer.splitAtBreakpoint': string;
  'answer.singleTrend': string;
  'answer.caveatTestsDisagree': string;
  'answer.caveatCentersDiverge': string;
  'answer.caveatHighAutocorr': string;
  'answer.reproducibleExports': string;
  'answer.verdictCardPng': string;
  'answer.copyPython': string;
  'answer.copied': string;
  'answer.labWorksheet': string;
  'answer.aquiferIllustration': string;
  'answer.plain': string;
  'answer.technical': string;
  'answer.inspect': string;
  'answer.compare': string;
  'answer.regions': string;
  'answer.labelStyleAria': string;
  'answer.layers': string;
  'answer.details': string;
  'answer.showLeftPanel': string;
  'answer.showRightPanel': string;
  'answer.hideRightPanel': string;
  'answer.skipToRegions': string;
  'answer.noRegionSelected': string;
  'answer.pointProbe': string;
  'answer.compareWithPair': string;
  'answer.linkCopied': string;
  'answer.linkCopyFailed': string;
  'answer.cancel': string;
  'answer.statistics': string;
  'answer.evidence': string;
  'answer.otherVariables': string;
  'answer.compareAnother': string;
  'answer.trendScanner': string;
  'answer.allRegionsOverview': string;
  'answer.drawAnArea': string;
  'answer.askAnalyst': string;
  'answer.openAnalyst': string;

  // Shell menus
  'menu.guidedTour': string;
  'menu.featuredPair': string;
  'menu.interfaceMap': string;
  'menu.aboutProject': string;
  'menu.caseStudies': string;
  'menu.compareAllBasins': string;
  'menu.comparePaired': string;
  'menu.factCheck': string;
  'menu.loadCsv': string;
  'menu.probePoint': string;
  'menu.resetOnboarding': string;
}

export type TranslationKey = keyof TranslationDict;

const en: TranslationDict = {
  'header.searchPlaceholder': 'Search regions, places, commands',
  'header.searchAria': 'Search regions, places and commands',
  'header.viewGroupAria': 'View',
  'header.view3D': '3D globe',
  'header.view3DTitle': 'Rotating globe',
  'header.view2D': '2D map',
  'header.view2DTitle': 'Flat map with no hidden far side',
  'header.importCsv': 'Import CSV',
  'header.importCsvTitle': 'Load your own NASA CSV (POWER, Giovanni, AppEEARS, NOAA)',
  'header.learn': 'Learn',
  'header.tools': 'Tools',
  'header.navAria': 'Learn and tools',
  'header.share': 'Share',
  'header.shareTitle': 'Copy a link to this exact view',
  'header.lightTheme': 'Light theme',
  'header.darkTheme': 'Dark theme',
  'header.languageLabel': 'Language',

  'left.title': 'Layers and regions',
  'left.hidePanel': 'Hide layers and regions panel',
  'left.variable': 'Variable',
  'left.colorBasinsBy': 'Color basins by',
  'left.overlayLabel': 'Satellite imagery overlay',
  'left.showImagery': 'Show imagery',
  'left.hideImagery': 'Hide imagery',
  'left.overlayNone': 'None (Natural Earth)',
  'left.imageryPaused': 'Imagery paused; selected layer preserved.',
  'left.removeImageLayer': 'Remove image layer',
  'left.legend': 'Legend',
  'left.mapKey': 'Map key',
  'left.regions': 'Regions',
  'left.searchRegions': 'Search regions',
  'left.searchPlaceholder': 'Search a basin or continent',
  'left.filterGroupAria': 'Filter regions by trend',
  'left.all': 'All',
  'left.significant': 'Significant',
  'left.strong': 'Strong',
  'left.disputed': 'Disputed',
  'left.flagships': 'Flagships',
  'left.flagshipBadge': 'Flagship',
  'left.drying': 'Drying',
  'left.wetting': 'Wetting',
  'left.negative': 'Negative',
  'left.positive': 'Positive',
  'left.notSignificant': 'Not significant',
  'left.loading': 'Loading…',
  'left.noRegionsMatch': 'No regions match these filters.',
  'left.clearFilters': 'Clear filters',
  'left.showAllRegions': 'Show all {count} regions',
  'left.sigCount': '{sig} of {total} significant',
  'left.pairedRegions': 'Paired regions',
  'left.modeTrend': 'Trend',
  'left.modeConsensus': '4-Test Consensus',
  'left.modeJplCsr': 'JPL vs. CSR',
  'left.modeDriver': 'Dominant Driver',
  'left.modeToe': 'Years to Detect',
  'left.modeRegime': 'BIC Regime',
  'left.modeDescTrend': 'Color basins by Theil-Sen trend slope for the selected variable.',
  'left.modeDescConsensus': 'Agreement across Naive MK, Hamed-Rao, Seasonal MK, and OLS-AR(1).',
  'left.modeDescJplCsr': 'Cross-center mascon agreement between NASA JPL and UT CSR RL06.3.',
  'left.modeDescDriver': 'Strongest lagged teleconnection index (ENSO MEI, IOD DMI, or NAO).',
  'left.modeDescToe': 'Year when trend signal-to-noise ratio exceeds 2.',
  'left.modeDescRegime': 'Best-fitting temporal trajectory: linear, step change, quadratic, or null.',
  'left.legendAgreeSig': 'Agree significant',
  'left.legendMethodsDisagree': 'Methods disagree',
  'left.legendAgreeNs': 'Agree not significant',
  'left.legendAgree': 'Agree',
  'left.legendDiverge': 'Diverge',
  'left.legendUnavailable': 'Unavailable',
  'left.legendDriverEnso': 'ENSO MEI',
  'left.legendDriverIod': 'IOD DMI',
  'left.legendDriverNao': 'NAO',
  'left.legendNoStrongDriver': 'No strong driver',
  'left.legendToeEmerged': 'Emerged (≤2026)',
  'left.legendToeNearTerm': 'Near-term (2027–2040)',
  'left.legendToeLongTerm': 'Long-term (>2040)',
  'left.legendRegimeStep': 'Step change',
  'left.legendRegimeQuad': 'Accelerating / Quad',
  'left.legendRegimeLinear': 'Linear',
  'left.legendRegimeNull': 'Null / flat',
  'left.varTws': 'Water storage',
  'left.varPrecip': 'Rainfall',
  'left.varTemp': 'Temperature',
  'left.varSoil': 'Soil moisture',
  'left.varEt': 'Evapotranspiration',
  'left.varRunoff': 'Runoff',
  'left.varNdvi': 'Vegetation (NDVI)',
  'left.varNo2': 'Tropospheric NO₂',

  'timeline.label': 'Timeline',
  'timeline.observed': 'Observed',
  'timeline.projected': 'Projected',
  'timeline.play': 'Play',
  'timeline.pause': 'Pause',
  'timeline.reset': 'Reset',
  'timeline.year': 'Year',
  'timeline.speedAria': 'Playback speed {speed}×',

  'welcome.title': 'New to Stratum-4D?',
  'welcome.intro': 'Find out where Earth’s water is changing, and whether the change is real.',
  'welcome.primaryCta': 'Start with a question',
  'welcome.secondaryCta': 'Watch the demo (90s)',
  'welcome.dismissCta': 'Explore on my own',
  'welcome.closeAria': 'Close welcome',

  'answer.trendSummaryAria': 'Trend summary',
  'answer.what': 'What',
  'answer.where': 'Where',
  'answer.howMuch': 'How much',
  'answer.significant': 'Significant',
  'answer.flyTo': 'Fly to',
  'answer.noTrend': 'No trend',
  'answer.yes': 'Yes',
  'answer.notYet': 'Not yet',
  'answer.agreeSig': '4/4 agree sig.',
  'answer.agreeNs': '4/4 agree n.s.',
  'answer.methodsDisagree': 'Methods disagree',
  'answer.jplCsrAgree': 'JPL/CSR Agree',
  'answer.jplCsrDiverge': 'JPL/CSR Diverge',
  'answer.splitAtBreakpoint': 'Split at Breakpoint',
  'answer.singleTrend': 'Single trend',
  'answer.caveatTestsDisagree': 'Tests disagree',
  'answer.caveatCentersDiverge': 'Processing centers diverge',
  'answer.caveatHighAutocorr': 'High autocorrelation persistence',
  'answer.reproducibleExports': 'Reproducible Exports',
  'answer.verdictCardPng': 'Verdict Card PNG',
  'answer.copyPython': 'Copy Python',
  'answer.copied': 'Copied!',
  'answer.labWorksheet': 'Lab Worksheet',
  'answer.aquiferIllustration': 'Conceptual Aquifer Illustration',
  'answer.plain': 'Plain',
  'answer.technical': 'Technical',
  'answer.inspect': 'Inspect',
  'answer.compare': 'Compare',
  'answer.regions': 'Regions',
  'answer.labelStyleAria': 'Label style',
  'answer.layers': 'Layers',
  'answer.details': 'Details',
  'answer.showLeftPanel': 'Show layers and regions panel',
  'answer.showRightPanel': 'Show region details panel',
  'answer.hideRightPanel': 'Hide region details panel',
  'answer.skipToRegions': 'Skip to region list',
  'answer.noRegionSelected': 'No region selected',
  'answer.pointProbe': 'Point probe',
  'answer.compareWithPair': 'Compare with its pair',
  'answer.linkCopied': 'Link copied',
  'answer.linkCopyFailed': 'Could not copy the link',
  'answer.cancel': 'Cancel',
  'answer.statistics': 'Statistics',
  'answer.evidence': 'Evidence and cross-checks',
  'answer.otherVariables': 'Other variables',
  'answer.compareAnother': 'Compare with another region',
  'answer.trendScanner': 'Trend scanner',
  'answer.allRegionsOverview': 'All regions overview',
  'answer.drawAnArea': 'Draw an area',
  'answer.askAnalyst': 'Ask the analyst',
  'answer.openAnalyst': 'Open the analyst',

  'menu.guidedTour': 'Guided tour (12 lessons)',
  'menu.featuredPair': 'Featured pair',
  'menu.interfaceMap': 'Interface map',
  'menu.aboutProject': 'About this project',
  'menu.caseStudies': 'Case studies',
  'menu.compareAllBasins': 'Compare all basins',
  'menu.comparePaired': 'Compare paired regions',
  'menu.factCheck': 'Fact-check climate claim',
  'menu.loadCsv': 'Load your own NASA CSV',
  'menu.probePoint': 'Probe any point on Earth',
  'menu.resetOnboarding': 'Reset onboarding',
};

const zhTW: TranslationDict = {
  'header.searchPlaceholder': '搜尋區域、地點或指令',
  'header.searchAria': '搜尋區域、地點與指令',
  'header.viewGroupAria': '檢視模式',
  'header.view3D': '3D 地球儀',
  'header.view3DTitle': '可旋轉的立體地球儀',
  'header.view2D': '2D 地圖',
  'header.view2DTitle': '完整呈現全球的平面地圖',
  'header.importCsv': '匯入 CSV',
  'header.importCsvTitle': '載入您的 NASA CSV 資料（POWER、Giovanni、AppEEARS、NOAA）',
  'header.learn': '學習',
  'header.tools': '工具',
  'header.navAria': '學習與工具',
  'header.share': '分享',
  'header.shareTitle': '複製目前檢視的連結',
  'header.lightTheme': '淺色主題',
  'header.darkTheme': '深色主題',
  'header.languageLabel': '語言',

  'left.title': '圖層與區域',
  'left.hidePanel': '隱藏圖層與區域面板',
  'left.variable': '變數',
  'left.colorBasinsBy': '流域著色依據',
  'left.overlayLabel': '衛星影像圖層',
  'left.showImagery': '顯示影像',
  'left.hideImagery': '隱藏影像',
  'left.overlayNone': '無（Natural Earth 底圖）',
  'left.imageryPaused': '影像已暫停；保留目前所選圖層。',
  'left.removeImageLayer': '移除影像圖層',
  'left.legend': '圖例',
  'left.mapKey': '地圖說明',
  'left.regions': '區域',
  'left.searchRegions': '搜尋區域',
  'left.searchPlaceholder': '搜尋流域或洲別',
  'left.filterGroupAria': '依趨勢篩選區域',
  'left.all': '全部',
  'left.significant': '顯著',
  'left.strong': '強顯著',
  'left.disputed': '方法分歧',
  'left.flagships': '代表區域',
  'left.flagshipBadge': '代表',
  'left.drying': '轉乾',
  'left.wetting': '轉濕',
  'left.negative': '負向',
  'left.positive': '正向',
  'left.notSignificant': '不顯著',
  'left.loading': '載入中…',
  'left.noRegionsMatch': '沒有符合篩選條件的區域。',
  'left.clearFilters': '清除篩選',
  'left.showAllRegions': '顯示全部 {count} 個區域',
  'left.sigCount': '{total} 個中有 {sig} 個顯著',
  'left.pairedRegions': '配對區域',
  'left.modeTrend': '趨勢斜率',
  'left.modeConsensus': '四檢定共識',
  'left.modeJplCsr': 'JPL 與 CSR 比較',
  'left.modeDriver': '主要驅動因子',
  'left.modeToe': '偵測所需年數',
  'left.modeRegime': 'BIC 狀態模型',
  'left.modeDescTrend': '依所選變數的 Theil-Sen 趨勢斜率為流域著色。',
  'left.modeDescConsensus': '比較 Naive MK、Hamed-Rao、季節性 MK 與 OLS-AR(1) 四種檢定的一致性。',
  'left.modeDescJplCsr': '比較 NASA JPL 與 UT CSR RL06.3 質量塊反演中心的一致性。',
  'left.modeDescDriver': '最強滯後遙相關指數（ENSO MEI、IOD DMI 或 NAO）。',
  'left.modeDescToe': '趨勢訊噪比超過 2 的年份。',
  'left.modeDescRegime': '最佳配適時間軌跡：線性、階躍變化、二次加速或無顯著變化。',
  'left.legendAgreeSig': '一致顯著',
  'left.legendMethodsDisagree': '方法分歧',
  'left.legendAgreeNs': '一致不顯著',
  'left.legendAgree': '一致',
  'left.legendDiverge': '分歧',
  'left.legendUnavailable': '無資料',
  'left.legendDriverEnso': '聖嬰指數 (ENSO MEI)',
  'left.legendDriverIod': '印度洋偶極 (IOD DMI)',
  'left.legendDriverNao': '北大西洋震盪 (NAO)',
  'left.legendNoStrongDriver': '無明顯驅動因子',
  'left.legendToeEmerged': '已浮現 (≤2026)',
  'left.legendToeNearTerm': '近期 (2027–2040)',
  'left.legendToeLongTerm': '長期 (>2040)',
  'left.legendRegimeStep': '階躍變化',
  'left.legendRegimeQuad': '加速／二次項',
  'left.legendRegimeLinear': '線性',
  'left.legendRegimeNull': '無變化／平坦',
  'left.varTws': '陸地儲水量',
  'left.varPrecip': '降雨量',
  'left.varTemp': '氣溫',
  'left.varSoil': '土壤濕度',
  'left.varEt': '蒸發散量',
  'left.varRunoff': '逕流量',
  'left.varNdvi': '植被 (NDVI)',
  'left.varNo2': '對流層 NO₂',

  'timeline.label': '時間軸',
  'timeline.observed': '觀測',
  'timeline.projected': '推估',
  'timeline.play': '播放',
  'timeline.pause': '暫停',
  'timeline.reset': '重設',
  'timeline.year': '年份',
  'timeline.speedAria': '播放速度 {speed} 倍',

  'welcome.title': '初次使用 Stratum-4D？',
  'welcome.intro': '探索全球水資源正在何處改變，並判斷這些變化是否具統計顯著性。',
  'welcome.primaryCta': '從一個問題開始',
  'welcome.secondaryCta': '觀看示範（90 秒）',
  'welcome.dismissCta': '自行探索',
  'welcome.closeAria': '關閉歡迎卡片',

  'answer.trendSummaryAria': '趨勢摘要',
  'answer.what': '指標',
  'answer.where': '位置',
  'answer.howMuch': '變化量',
  'answer.significant': '顯著性',
  'answer.flyTo': '飛往此處',
  'answer.noTrend': '無趨勢',
  'answer.yes': '是',
  'answer.notYet': '尚未',
  'answer.agreeSig': '4/4 皆顯著',
  'answer.agreeNs': '4/4 皆不顯著',
  'answer.methodsDisagree': '檢定結果分歧',
  'answer.jplCsrAgree': 'JPL/CSR 一致',
  'answer.jplCsrDiverge': 'JPL/CSR 分歧',
  'answer.splitAtBreakpoint': '於轉折點分段',
  'answer.singleTrend': '單一趨勢',
  'answer.caveatTestsDisagree': '統計檢定結果分歧',
  'answer.caveatCentersDiverge': '資料處理中心結果分歧',
  'answer.caveatHighAutocorr': '高度自相關持續性',
  'answer.reproducibleExports': '可重現匯出',
  'answer.verdictCardPng': '判定卡 PNG',
  'answer.copyPython': '複製 Python',
  'answer.copied': '已複製！',
  'answer.labWorksheet': '實驗學習單',
  'answer.aquiferIllustration': '概念性含水層示意圖',
  'answer.plain': '白話',
  'answer.technical': '專業',
  'answer.inspect': '檢視',
  'answer.compare': '比較',
  'answer.regions': '區域',
  'answer.labelStyleAria': '標籤風格',
  'answer.layers': '圖層',
  'answer.details': '詳情',
  'answer.showLeftPanel': '顯示圖層與區域面板',
  'answer.showRightPanel': '顯示區域詳情面板',
  'answer.hideRightPanel': '隱藏區域詳情面板',
  'answer.skipToRegions': '跳至區域清單',
  'answer.noRegionSelected': '未選取區域',
  'answer.pointProbe': '單點探測',
  'answer.compareWithPair': '與配對區域比較',
  'answer.linkCopied': '已複製連結',
  'answer.linkCopyFailed': '無法複製連結',
  'answer.cancel': '取消',
  'answer.statistics': '統計數據',
  'answer.evidence': '證據與交叉驗證',
  'answer.otherVariables': '其他變數',
  'answer.compareAnother': '與其他區域比較',
  'answer.trendScanner': '趨勢掃描器',
  'answer.allRegionsOverview': '全球區域總覽',
  'answer.drawAnArea': '框選區域',
  'answer.askAnalyst': '詢問分析師',
  'answer.openAnalyst': '開啟分析師',

  'menu.guidedTour': '導覽教學（12 單元）',
  'menu.featuredPair': '精選配對',
  'menu.interfaceMap': '介面說明',
  'menu.aboutProject': '關於本專案',
  'menu.caseStudies': '案例研究',
  'menu.compareAllBasins': '比較所有流域',
  'menu.comparePaired': '比較配對區域',
  'menu.factCheck': '查核氣候宣稱',
  'menu.loadCsv': '載入您的 NASA CSV',
  'menu.probePoint': '探測地球任意一點',
  'menu.resetOnboarding': '重設導覽提示',
};

const ja: TranslationDict = {
  'header.searchPlaceholder': '地域・場所・コマンドを検索',
  'header.searchAria': '地域、場所、コマンドを検索',
  'header.viewGroupAria': '表示',
  'header.view3D': '3D 地球儀',
  'header.view3DTitle': '回転する地球儀',
  'header.view2D': '2D 地図',
  'header.view2DTitle': '裏側の隠れない平面地図',
  'header.importCsv': 'CSV 取込',
  'header.importCsvTitle': '独自の NASA CSV を読み込み（POWER、Giovanni、AppEEARS、NOAA）',
  'header.learn': '学ぶ',
  'header.tools': 'ツール',
  'header.navAria': '学習とツール',
  'header.share': '共有',
  'header.shareTitle': 'この表示のリンクをコピー',
  'header.lightTheme': 'ライトテーマ',
  'header.darkTheme': 'ダークテーマ',
  'header.languageLabel': '言語',

  'left.title': 'レイヤーと地域',
  'left.hidePanel': 'レイヤーと地域パネルを閉じる',
  'left.variable': '変数',
  'left.colorBasinsBy': '流域の色分け基準',
  'left.overlayLabel': '衛星画像オーバーレイ',
  'left.showImagery': '画像を表示',
  'left.hideImagery': '画像を非表示',
  'left.overlayNone': 'なし（Natural Earth）',
  'left.imageryPaused': '画像を一時停止中（選択レイヤーは保持）。',
  'left.removeImageLayer': '画像レイヤーを削除',
  'left.legend': '凡例',
  'left.mapKey': '地図の読み方',
  'left.regions': '地域',
  'left.searchRegions': '地域を検索',
  'left.searchPlaceholder': '流域または大陸で検索',
  'left.filterGroupAria': 'トレンドで地域を絞り込む',
  'left.all': 'すべて',
  'left.significant': '有意',
  'left.strong': '強有意',
  'left.disputed': '見解相違',
  'left.flagships': '主要流域',
  'left.flagshipBadge': '主要',
  'left.drying': '乾燥傾向',
  'left.wetting': '湿潤傾向',
  'left.negative': '減少',
  'left.positive': '増加',
  'left.notSignificant': '非有意',
  'left.loading': '読み込み中…',
  'left.noRegionsMatch': '条件に一致する地域がありません。',
  'left.clearFilters': '絞り込みを解除',
  'left.showAllRegions': '全 {count} 地域を表示',
  'left.sigCount': '{total} 件中 {sig} 件が有意',
  'left.pairedRegions': 'ペア地域',
  'left.modeTrend': 'トレンド',
  'left.modeConsensus': '4検定の一致',
  'left.modeJplCsr': 'JPL 対 CSR',
  'left.modeDriver': '主要駆動因子',
  'left.modeToe': '検出までの年数',
  'left.modeRegime': 'BIC レジーム',
  'left.modeDescTrend': '選択した変数の Theil-Sen トレンド傾きで流域を色分けします。',
  'left.modeDescConsensus': 'Naive MK・Hamed-Rao・季節性 MK・OLS-AR(1) の 4 検定の一致度を示します。',
  'left.modeDescJplCsr': 'NASA JPL と UT CSR RL06.3 マスコン解析センター間の一致度を示します。',
  'left.modeDescDriver': '最も強いラグ付きテレコネクション指数（ENSO MEI・IOD DMI・NAO）。',
  'left.modeDescToe': 'トレンドの信号雑音比（S/N）が 2 を超える年。',
  'left.modeDescRegime': '最適合の時間変化モデル：線形、ステップ変化、二次、または変化なし。',
  'left.legendAgreeSig': '有意で一致',
  'left.legendMethodsDisagree': '手法間で不一致',
  'left.legendAgreeNs': '非有意で一致',
  'left.legendAgree': '一致',
  'left.legendDiverge': '乖離',
  'left.legendUnavailable': '利用不可',
  'left.legendDriverEnso': 'エルニーニョ (ENSO MEI)',
  'left.legendDriverIod': 'インド洋ダイポール (IOD DMI)',
  'left.legendDriverNao': '北大西洋振動 (NAO)',
  'left.legendNoStrongDriver': '強い駆動因子なし',
  'left.legendToeEmerged': '出現済み (≤2026)',
  'left.legendToeNearTerm': '短期 (2027–2040)',
  'left.legendToeLongTerm': '長期 (>2040)',
  'left.legendRegimeStep': 'ステップ変化',
  'left.legendRegimeQuad': '加速・二次',
  'left.legendRegimeLinear': '線形',
  'left.legendRegimeNull': 'なし・横ばい',
  'left.varTws': '陸水貯留量',
  'left.varPrecip': '降水量',
  'left.varTemp': '気温',
  'left.varSoil': '土壌水分',
  'left.varEt': '蒸発散量',
  'left.varRunoff': '流出量',
  'left.varNdvi': '植生 (NDVI)',
  'left.varNo2': '対流圏 NO₂',

  'timeline.label': 'タイムライン',
  'timeline.observed': '観測',
  'timeline.projected': '予測',
  'timeline.play': '再生',
  'timeline.pause': '一時停止',
  'timeline.reset': 'リセット',
  'timeline.year': '年',
  'timeline.speedAria': '再生速度 {speed}倍',

  'welcome.title': 'Stratum-4D は初めてですか？',
  'welcome.intro': '地球の水がどこで変化しており、その変化が統計的に確かかどうかを調べましょう。',
  'welcome.primaryCta': '問いかけから始める',
  'welcome.secondaryCta': 'デモを見る（90秒）',
  'welcome.dismissCta': '自由に探索する',
  'welcome.closeAria': '案内を閉じる',

  'answer.trendSummaryAria': 'トレンドの要約',
  'answer.what': '対象',
  'answer.where': '場所',
  'answer.howMuch': '変化量',
  'answer.significant': '有意性',
  'answer.flyTo': '移動',
  'answer.noTrend': '傾向なし',
  'answer.yes': 'はい',
  'answer.notYet': '未確定',
  'answer.agreeSig': '4/4 有意で一致',
  'answer.agreeNs': '4/4 非有意で一致',
  'answer.methodsDisagree': '検定間で不一致',
  'answer.jplCsrAgree': 'JPL/CSR 一致',
  'answer.jplCsrDiverge': 'JPL/CSR 乖離',
  'answer.splitAtBreakpoint': '変化点で分割',
  'answer.singleTrend': '単一トレンド',
  'answer.caveatTestsDisagree': '検定間で結果が不一致',
  'answer.caveatCentersDiverge': '解析センター間で乖離',
  'answer.caveatHighAutocorr': '高い自己相関の持続性',
  'answer.reproducibleExports': '再現可能な出力',
  'answer.verdictCardPng': '判定カード PNG',
  'answer.copyPython': 'Python をコピー',
  'answer.copied': 'コピー完了',
  'answer.labWorksheet': '実習ワークシート',
  'answer.aquiferIllustration': '概念的帯水層イラスト',
  'answer.plain': '平易',
  'answer.technical': '専門',
  'answer.inspect': '詳細',
  'answer.compare': '比較',
  'answer.regions': '地域',
  'answer.labelStyleAria': '表記スタイル',
  'answer.layers': 'レイヤー',
  'answer.details': '詳細',
  'answer.showLeftPanel': 'レイヤーと地域パネルを表示',
  'answer.showRightPanel': '地域詳細パネルを表示',
  'answer.hideRightPanel': '地域詳細パネルを閉じる',
  'answer.skipToRegions': '地域一覧へ移動',
  'answer.noRegionSelected': '地域が未選択です',
  'answer.pointProbe': '地点プローブ',
  'answer.compareWithPair': 'ペア地域と比較',
  'answer.linkCopied': 'リンクをコピーしました',
  'answer.linkCopyFailed': 'リンクをコピーできませんでした',
  'answer.cancel': 'キャンセル',
  'answer.statistics': '統計情報',
  'answer.evidence': '根拠と相互検証',
  'answer.otherVariables': 'その他の変数',
  'answer.compareAnother': '別の地域と比較',
  'answer.trendScanner': 'トレンドスキャナー',
  'answer.allRegionsOverview': '全地域の概要',
  'answer.drawAnArea': '範囲を指定',
  'answer.askAnalyst': 'アナリストに質問',
  'answer.openAnalyst': 'アナリストを開く',

  'menu.guidedTour': 'ガイドツアー（12章）',
  'menu.featuredPair': '注目のペア',
  'menu.interfaceMap': '画面構成ガイド',
  'menu.aboutProject': 'このプロジェクトについて',
  'menu.caseStudies': 'ケーススタディ',
  'menu.compareAllBasins': '全流域を比較',
  'menu.comparePaired': 'ペア地域を比較',
  'menu.factCheck': '気候主張を検証',
  'menu.loadCsv': '独自の NASA CSV を読む',
  'menu.probePoint': '地球上の任意地点を調査',
  'menu.resetOnboarding': '初回案内を再表示',
};

const de: TranslationDict = {
  'header.searchPlaceholder': 'Regionen, Orte, Befehle suchen',
  'header.searchAria': 'Regionen, Orte und Befehle suchen',
  'header.viewGroupAria': 'Ansicht',
  'header.view3D': '3D-Globus',
  'header.view3DTitle': 'Drehbarer Globus',
  'header.view2D': '2D-Karte',
  'header.view2DTitle': 'Flache Karte ohne verdeckte Rückseite',
  'header.importCsv': 'CSV laden',
  'header.importCsvTitle': 'Eigene NASA-CSV laden (POWER, Giovanni, AppEEARS, NOAA)',
  'header.learn': 'Lernen',
  'header.tools': 'Werkzeuge',
  'header.navAria': 'Lernen und Werkzeuge',
  'header.share': 'Teilen',
  'header.shareTitle': 'Link zu genau dieser Ansicht kopieren',
  'header.lightTheme': 'Helles Design',
  'header.darkTheme': 'Dunkles Design',
  'header.languageLabel': 'Sprache',

  'left.title': 'Ebenen und Regionen',
  'left.hidePanel': 'Seitenleiste für Ebenen und Regionen ausblenden',
  'left.variable': 'Messgröße',
  'left.colorBasinsBy': 'Becken einfärben nach',
  'left.overlayLabel': 'Satellitenbild-Überlagerung',
  'left.showImagery': 'Bild zeigen',
  'left.hideImagery': 'Bild ausblenden',
  'left.overlayNone': 'Keine (Natural Earth)',
  'left.imageryPaused': 'Bild pausiert; gewählte Ebene bleibt erhalten.',
  'left.removeImageLayer': 'Bildebene entfernen',
  'left.legend': 'Legende',
  'left.mapKey': 'Kartenschlüssel',
  'left.regions': 'Regionen',
  'left.searchRegions': 'Regionen suchen',
  'left.searchPlaceholder': 'Becken oder Kontinent suchen',
  'left.filterGroupAria': 'Regionen nach Trend filtern',
  'left.all': 'Alle',
  'left.significant': 'Signifikant',
  'left.strong': 'Stark',
  'left.disputed': 'Strittig',
  'left.flagships': 'Leitregionen',
  'left.flagshipBadge': 'Leitregion',
  'left.drying': 'Austrocknend',
  'left.wetting': 'Feuchter',
  'left.negative': 'Negativ',
  'left.positive': 'Positiv',
  'left.notSignificant': 'Nicht signifikant',
  'left.loading': 'Wird geladen…',
  'left.noRegionsMatch': 'Keine Regionen passen zu diesen Filtern.',
  'left.clearFilters': 'Filter zurücksetzen',
  'left.showAllRegions': 'Alle {count} Regionen anzeigen',
  'left.sigCount': '{sig} von {total} signifikant',
  'left.pairedRegions': 'Gepaarte Regionen',
  'left.modeTrend': 'Trend',
  'left.modeConsensus': '4-Test-Konsens',
  'left.modeJplCsr': 'JPL vs. CSR',
  'left.modeDriver': 'Haupttreiber',
  'left.modeToe': 'Jahre bis Nachweis',
  'left.modeRegime': 'BIC-Regime',
  'left.modeDescTrend': 'Becken nach Theil-Sen-Trendsteigung der gewählten Messgröße einfärben.',
  'left.modeDescConsensus': 'Übereinstimmung von Naive MK, Hamed-Rao, saisonalem MK und OLS-AR(1).',
  'left.modeDescJplCsr': 'Vergleich der Mascon-Lösungen von NASA JPL und UT CSR RL06.3.',
  'left.modeDescDriver': 'Stärkster zeitverzögerter Telekonnektionsindex (ENSO MEI, IOD DMI oder NAO).',
  'left.modeDescToe': 'Jahr, in dem das Signal-Rausch-Verhältnis des Trends 2 überschreitet.',
  'left.modeDescRegime': 'Bestpassender Verlauf: linear, Stufensprung, quadratisch oder flach.',
  'left.legendAgreeSig': 'Einig: signifikant',
  'left.legendMethodsDisagree': 'Methoden uneinig',
  'left.legendAgreeNs': 'Einig: nicht signifikant',
  'left.legendAgree': 'Einig',
  'left.legendDiverge': 'Abweichend',
  'left.legendUnavailable': 'Nicht verfügbar',
  'left.legendDriverEnso': 'ENSO MEI',
  'left.legendDriverIod': 'IOD DMI',
  'left.legendDriverNao': 'NAO',
  'left.legendNoStrongDriver': 'Kein starker Treiber',
  'left.legendToeEmerged': 'Nachgewiesen (≤2026)',
  'left.legendToeNearTerm': 'Kurzfristig (2027–2040)',
  'left.legendToeLongTerm': 'Langfristig (>2040)',
  'left.legendRegimeStep': 'Stufensprung',
  'left.legendRegimeQuad': 'Beschleunigt / quadr.',
  'left.legendRegimeLinear': 'Linear',
  'left.legendRegimeNull': 'Kein Trend / flach',
  'left.varTws': 'Wasserspeicher',
  'left.varPrecip': 'Niederschlag',
  'left.varTemp': 'Temperatur',
  'left.varSoil': 'Bodenfeuchte',
  'left.varEt': 'Evapotranspiration',
  'left.varRunoff': 'Abfluss',
  'left.varNdvi': 'Vegetation (NDVI)',
  'left.varNo2': 'Troposphärisches NO₂',

  'timeline.label': 'Zeitachse',
  'timeline.observed': 'Beobachtet',
  'timeline.projected': 'Projiziert',
  'timeline.play': 'Abspielen',
  'timeline.pause': 'Pausieren',
  'timeline.reset': 'Zurücksetzen',
  'timeline.year': 'Jahr',
  'timeline.speedAria': 'Wiedergabetempo {speed}×',

  'welcome.title': 'Neu bei Stratum-4D?',
  'welcome.intro': 'Entdecken Sie, wo sich das Wasser der Erde verändert – und ob die Änderung statistisch belastbar ist.',
  'welcome.primaryCta': 'Mit einer Frage starten',
  'welcome.secondaryCta': 'Demo ansehen (90 s)',
  'welcome.dismissCta': 'Selbst erkunden',
  'welcome.closeAria': 'Begrüßung schließen',

  'answer.trendSummaryAria': 'Trendzusammenfassung',
  'answer.what': 'Was',
  'answer.where': 'Wo',
  'answer.howMuch': 'Ausmaß',
  'answer.significant': 'Signifikant',
  'answer.flyTo': 'Anfliegen',
  'answer.noTrend': 'Kein Trend',
  'answer.yes': 'Ja',
  'answer.notYet': 'Noch nicht',
  'answer.agreeSig': '4/4 signifikant',
  'answer.agreeNs': '4/4 n. s.',
  'answer.methodsDisagree': 'Methoden uneinig',
  'answer.jplCsrAgree': 'JPL/CSR einig',
  'answer.jplCsrDiverge': 'JPL/CSR abweichend',
  'answer.splitAtBreakpoint': 'Am Bruchpunkt teilen',
  'answer.singleTrend': 'Einzelner Trend',
  'answer.caveatTestsDisagree': 'Tests uneinig',
  'answer.caveatCentersDiverge': 'Auswertungszentren weichen ab',
  'answer.caveatHighAutocorr': 'Hohe Autokorrelationspersistenz',
  'answer.reproducibleExports': 'Reproduzierbare Exporte',
  'answer.verdictCardPng': 'Befundkarte PNG',
  'answer.copyPython': 'Python kopieren',
  'answer.copied': 'Kopiert!',
  'answer.labWorksheet': 'Arbeitsblatt',
  'answer.aquiferIllustration': 'Konzeptuelle Grundwasserleiter-Grafik',
  'answer.plain': 'Einfach',
  'answer.technical': 'Fachlich',
  'answer.inspect': 'Prüfen',
  'answer.compare': 'Vergleichen',
  'answer.regions': 'Regionen',
  'answer.labelStyleAria': 'Beschriftungsstil',
  'answer.layers': 'Ebenen',
  'answer.details': 'Details',
  'answer.showLeftPanel': 'Ebenen- und Regionenleiste anzeigen',
  'answer.showRightPanel': 'Regionsdetails anzeigen',
  'answer.hideRightPanel': 'Regionsdetails ausblenden',
  'answer.skipToRegions': 'Zur Regionenliste springen',
  'answer.noRegionSelected': 'Keine Region ausgewählt',
  'answer.pointProbe': 'Punktprobe',
  'answer.compareWithPair': 'Mit Partnerregion vergleichen',
  'answer.linkCopied': 'Link kopiert',
  'answer.linkCopyFailed': 'Link konnte nicht kopiert werden',
  'answer.cancel': 'Abbrechen',
  'answer.statistics': 'Statistik',
  'answer.evidence': 'Belege und Gegenprüfungen',
  'answer.otherVariables': 'Weitere Messgrößen',
  'answer.compareAnother': 'Mit anderer Region vergleichen',
  'answer.trendScanner': 'Trendscanner',
  'answer.allRegionsOverview': 'Übersicht aller Regionen',
  'answer.drawAnArea': 'Gebiet aufziehen',
  'answer.askAnalyst': 'Analysten fragen',
  'answer.openAnalyst': 'Analysten öffnen',

  'menu.guidedTour': 'Geführte Tour (12 Lektionen)',
  'menu.featuredPair': 'Ausgewähltes Paar',
  'menu.interfaceMap': 'Oberflächenübersicht',
  'menu.aboutProject': 'Über dieses Projekt',
  'menu.caseStudies': 'Fallstudien',
  'menu.compareAllBasins': 'Alle Becken vergleichen',
  'menu.comparePaired': 'Gepaarte Regionen vergleichen',
  'menu.factCheck': 'Klimaaussage prüfen',
  'menu.loadCsv': 'Eigene NASA-CSV laden',
  'menu.probePoint': 'Beliebigen Punkt untersuchen',
  'menu.resetOnboarding': 'Einführung zurücksetzen',
};

const fr: TranslationDict = {
  'header.searchPlaceholder': 'Rechercher régions, lieux, commandes',
  'header.searchAria': 'Rechercher des régions, des lieux et des commandes',
  'header.viewGroupAria': 'Vue',
  'header.view3D': 'Globe 3D',
  'header.view3DTitle': 'Globe orientable',
  'header.view2D': 'Carte 2D',
  'header.view2DTitle': 'Planisphère complet sans face cachée',
  'header.importCsv': 'Importer CSV',
  'header.importCsvTitle': 'Charger votre fichier CSV NASA (POWER, Giovanni, AppEEARS, NOAA)',
  'header.learn': 'Apprendre',
  'header.tools': 'Outils',
  'header.navAria': 'Apprendre et outils',
  'header.share': 'Partager',
  'header.shareTitle': 'Copier un lien vers cette vue exacte',
  'header.lightTheme': 'Thème clair',
  'header.darkTheme': 'Thème sombre',
  'header.languageLabel': 'Langue',

  'left.title': 'Calques et régions',
  'left.hidePanel': 'Masquer le panneau des calques et régions',
  'left.variable': 'Grandeur mesurée',
  'left.colorBasinsBy': 'Colorer les bassins selon',
  'left.overlayLabel': 'Calque d’imagerie satellite',
  'left.showImagery': 'Afficher l’imagerie',
  'left.hideImagery': 'Masquer l’imagerie',
  'left.overlayNone': 'Aucun (Natural Earth)',
  'left.imageryPaused': 'Imagerie en pause ; calque sélectionné conservé.',
  'left.removeImageLayer': 'Retirer le calque d’image',
  'left.legend': 'Légende',
  'left.mapKey': 'Clé cartographique',
  'left.regions': 'Régions',
  'left.searchRegions': 'Rechercher des régions',
  'left.searchPlaceholder': 'Chercher un bassin ou un continent',
  'left.filterGroupAria': 'Filtrer les régions par tendance',
  'left.all': 'Tous',
  'left.significant': 'Significatif',
  'left.strong': 'Fort',
  'left.disputed': 'Disputé',
  'left.flagships': 'Phares',
  'left.flagshipBadge': 'Phare',
  'left.drying': 'Assèchement',
  'left.wetting': 'Humidification',
  'left.negative': 'Négatif',
  'left.positive': 'Positif',
  'left.notSignificant': 'Non significatif',
  'left.loading': 'Chargement…',
  'left.noRegionsMatch': 'Aucune région ne correspond à ces filtres.',
  'left.clearFilters': 'Effacer les filtres',
  'left.showAllRegions': 'Afficher les {count} régions',
  'left.sigCount': '{sig} sur {total} significatives',
  'left.pairedRegions': 'Régions appariées',
  'left.modeTrend': 'Tendance',
  'left.modeConsensus': 'Consensus 4 tests',
  'left.modeJplCsr': 'JPL contre CSR',
  'left.modeDriver': 'Facteur dominant',
  'left.modeToe': 'Années de détection',
  'left.modeRegime': 'Régime BIC',
  'left.modeDescTrend': 'Colorer les bassins selon la pente de tendance Theil-Sen de la variable.',
  'left.modeDescConsensus': 'Accord entre Naive MK, Hamed-Rao, MK saisonnier et OLS-AR(1).',
  'left.modeDescJplCsr': 'Concordance inter-centres des mascons NASA JPL et UT CSR RL06.3.',
  'left.modeDescDriver': 'Indice de téléconnexion décalé dominant (ENSO MEI, IOD DMI ou NAO).',
  'left.modeDescToe': 'Année où le rapport signal/bruit de la tendance dépasse 2.',
  'left.modeDescRegime': 'Trajectoire optimale : linéaire, saut, quadratique ou nulle.',
  'left.legendAgreeSig': 'Accord : significatif',
  'left.legendMethodsDisagree': 'Méthodes divergentes',
  'left.legendAgreeNs': 'Accord : non significatif',
  'left.legendAgree': 'Concordants',
  'left.legendDiverge': 'Divergents',
  'left.legendUnavailable': 'Indisponible',
  'left.legendDriverEnso': 'ENSO MEI',
  'left.legendDriverIod': 'IOD DMI',
  'left.legendDriverNao': 'NAO',
  'left.legendNoStrongDriver': 'Aucun facteur dominant',
  'left.legendToeEmerged': 'Émergé (≤2026)',
  'left.legendToeNearTerm': 'Court terme (2027–2040)',
  'left.legendToeLongTerm': 'Long terme (>2040)',
  'left.legendRegimeStep': 'Saut brutal',
  'left.legendRegimeQuad': 'Accéléré / quad.',
  'left.legendRegimeLinear': 'Linéaire',
  'left.legendRegimeNull': 'Nul / plat',
  'left.varTws': 'Stock d’eau',
  'left.varPrecip': 'Précipitations',
  'left.varTemp': 'Température',
  'left.varSoil': 'Humidité du sol',
  'left.varEt': 'Évapotranspiration',
  'left.varRunoff': 'Ruissellement',
  'left.varNdvi': 'Végétation (NDVI)',
  'left.varNo2': 'NO₂ troposphérique',

  'timeline.label': 'Chronologie',
  'timeline.observed': 'Observé',
  'timeline.projected': 'Projeté',
  'timeline.play': 'Lire',
  'timeline.pause': 'Suspendre',
  'timeline.reset': 'Réinitialiser',
  'timeline.year': 'Année',
  'timeline.speedAria': 'Vitesse de lecture {speed}×',

  'welcome.title': 'Nouveau sur Stratum-4D ?',
  'welcome.intro': 'Découvrez où l’eau de la Terre évolue et si ce changement est statistiquement fondé.',
  'welcome.primaryCta': 'Commencer par une question',
  'welcome.secondaryCta': 'Voir la démo (90 s)',
  'welcome.dismissCta': 'Explorer librement',
  'welcome.closeAria': 'Fermer l’accueil',

  'answer.trendSummaryAria': 'Synthèse de tendance',
  'answer.what': 'Quoi',
  'answer.where': 'Où',
  'answer.howMuch': 'Ampleur',
  'answer.significant': 'Significatif',
  'answer.flyTo': 'Centrer',
  'answer.noTrend': 'Sans tendance',
  'answer.yes': 'Oui',
  'answer.notYet': 'Pas encore',
  'answer.agreeSig': '4/4 signif.',
  'answer.agreeNs': '4/4 n. s.',
  'answer.methodsDisagree': 'Méthodes divergentes',
  'answer.jplCsrAgree': 'JPL/CSR concordants',
  'answer.jplCsrDiverge': 'JPL/CSR divergents',
  'answer.splitAtBreakpoint': 'Scinder à la rupture',
  'answer.singleTrend': 'Tendance unique',
  'answer.caveatTestsDisagree': 'Désaccord entre les tests',
  'answer.caveatCentersDiverge': 'Centres de traitement divergents',
  'answer.caveatHighAutocorr': 'Forte persistance autocorrélée',
  'answer.reproducibleExports': 'Exports reproductibles',
  'answer.verdictCardPng': 'Carte-verdict PNG',
  'answer.copyPython': 'Copier Python',
  'answer.copied': 'Copié !',
  'answer.labWorksheet': 'Fiche pratique',
  'answer.aquiferIllustration': 'Illustration conceptuelle d’aquifère',
  'answer.plain': 'Simple',
  'answer.technical': 'Technique',
  'answer.inspect': 'Inspecter',
  'answer.compare': 'Comparer',
  'answer.regions': 'Régions',
  'answer.labelStyleAria': 'Style des libellés',
  'answer.layers': 'Calques',
  'answer.details': 'Détails',
  'answer.showLeftPanel': 'Afficher le panneau des calques et régions',
  'answer.showRightPanel': 'Afficher le panneau de détails',
  'answer.hideRightPanel': 'Masquer le panneau de détails',
  'answer.skipToRegions': 'Aller à la liste des régions',
  'answer.noRegionSelected': 'Aucune région sélectionnée',
  'answer.pointProbe': 'Sonde ponctuelle',
  'answer.compareWithPair': 'Comparer avec sa paire',
  'answer.linkCopied': 'Lien copié',
  'answer.linkCopyFailed': 'Impossible de copier le lien',
  'answer.cancel': 'Annuler',
  'answer.statistics': 'Statistiques',
  'answer.evidence': 'Preuves et recoupements',
  'answer.otherVariables': 'Autres variables',
  'answer.compareAnother': 'Comparer avec une autre région',
  'answer.trendScanner': 'Analyseur de tendances',
  'answer.allRegionsOverview': 'Vue d’ensemble des régions',
  'answer.drawAnArea': 'Tracer une zone',
  'answer.askAnalyst': 'Interroger l’analyste',
  'answer.openAnalyst': 'Ouvrir l’analyste',

  'menu.guidedTour': 'Visite guidée (12 leçons)',
  'menu.featuredPair': 'Paire vedette',
  'menu.interfaceMap': 'Carte de l’interface',
  'menu.aboutProject': 'À propos du projet',
  'menu.caseStudies': 'Études de cas',
  'menu.compareAllBasins': 'Comparer tous les bassins',
  'menu.comparePaired': 'Comparer les régions appariées',
  'menu.factCheck': 'Vérifier une affirmation climatique',
  'menu.loadCsv': 'Charger votre CSV NASA',
  'menu.probePoint': 'Sonder un point sur Terre',
  'menu.resetOnboarding': 'Réinitialiser l’accueil',
};

export const TRANSLATIONS: Record<Locale, TranslationDict> = {
  en,
  'zh-TW': zhTW,
  ja,
  de,
  fr,
};
