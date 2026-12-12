import catalog from "./catalog.json" with { type: "json" };

const ROMAN = { "Ⅰ": "I", "Ⅱ": "II", "Ⅲ": "III", "I": "I", "II": "II", "III": "III" };

const SIGNALS = {
  ivd: /试剂|试纸|检测盒|检测卡|校准品|质控品|体外诊断|抗原|抗体|核酸|PCR|ELISA|测序|免疫分析|生化分析/i,
  blood: /艾滋|HIV|肝炎|梅毒|血型|HLA|白细胞抗原|移植|肿瘤标志物|癌胚|甲胎|PSA|核酸|基因突变/i,
  implant: /植入|埋植|长期留置|骨板|骨钉|螺钉|融合器|支架|人工晶体|心脏瓣膜|起搏器|封堵器/i,
  activeTreat: /激光|射频|微波|超声刀|消融|电凝|透析|体外循环|放疗|质子|中子|冷冻治疗|热疗/i,
  sterile: /无菌|灭菌|一次性使用|环氧乙烷|辐照灭菌/i,
  software: /软件|算法|人工智能|\bAI\b|辅助诊断|辅助决策|影像|模型|深度学习/i,
  wellness: /按摩|理疗仪|健身|美容仪|减肥|睡眠|放松|保健|缓解疲劳/i,
  disease: /治疗|诊断|预防|疾病|患者|临床|病灶|肿瘤|血糖|血压|心律|感染/i,
  contact: /接触|侵入|穿刺|导管|内窥|内镜|镜体|皮下|血管内/i,
  monitor: /监测|监护|连续测量|可穿戴|传感器/i
};

const GAP_LIBRARY = {
  I: [
    "Record-filing form and applicant qualification documents",
    "Product technical requirements matched to the shipped version",
    "Test report from a qualified lab, plus IFU and label set",
    "Manufacturing quality system statement and risk analysis"
  ],
  II: [
    "Product technical requirements and a type-test report from a qualified lab",
    "Clinical evaluation dossier: equivalence route or a written exemption rationale",
    "Quality management system inspection materials",
    "Software, biocompatibility, sterilization research as applicable"
  ],
  III: [
    "Full clinical evaluation report, or a trial run to the required standard",
    "Clinical trial approval where the product sits in the regulated trial scope",
    "Algorithm research, cybersecurity and traceability documentation",
    "Post-market surveillance and tracing arrangements"
  ],
  NONE: [
    "A written claims review before any public launch",
    "Intended-use sentence kept identical across IFU, label and app copy",
    "A re-check trigger if a disease claim enters the marketing copy"
  ]
};

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[\s\u3000]+/g, "")
    .replace(/[，。、；：？！“”‘’（）()【】\[\]{}<>《》·\-—_/\\|,.;:!?'"]/g, "");
}

function features(text) {
  const t = norm(text);
  const grams = new Set();
  const cjk = t.match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of cjk) {
    for (let i = 0; i < run.length - 1; i++) grams.add(run.slice(i, i + 2));
    if (run.length === 1) grams.add(run);
  }
  const words = t.match(/[a-z0-9]{2,}/g) || [];
  for (const w of words) grams.add(w);
  return grams;
}

function overlapScore(grams, text, weight) {
  if (!text) return 0;
  const t = norm(text);
  let hit = 0;
  for (const g of grams) if (t.includes(g)) hit += g.length > 1 ? 1 : 0.4;
  return hit * weight;
}

function rank(text) {
  const grams = features(text);
  const scored = [];
  for (const item of catalog) {
    const nameScore = overlapScore(grams, item.n + item.e, 3);
    const descScore = overlapScore(grams, item.d + item.u, 1);
    const score = nameScore * 2 + descScore;
    if (score > 0) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 5);
}

const HIGH_RISK_WORDS = /植入|导管|球囊|支架|封堵器|接触镜|隐形眼镜|注射针|透析|激光|臭氧|射频|消融|起搏|除颤|放射|磁共振|MRI|CT|PET|导航|定位系统|止血|明胶|人工晶体|骨板|融合器|螺钉|辅助诊断|辅助检测|分诊/;

// Common product families where a pure text match tends to grab a neighbouring
// catalogue entry. Each entry names the entry a reviewer would expect first.
const ALIASES = [
  { re: /动态血糖|连续血糖|CGM|皮下植入.*血糖/, code: "07-04-03", name: "动态血糖/葡萄糖监测设备", cls: "III" },
  { re: /血糖|葡萄糖/, code: "22-02-02", name: "血糖及血糖相关参数分析仪器", cls: "II" },
  { re: /心电|心电图|ECG|心律/, not: /植入/, code: "07-03-01", name: "心电测量、分析设备", cls: "II" },
  { re: /血压/, not: /有创|传感器/, code: "07-03-03", name: "无创血压测量设备", cls: "II" },
  { re: /血氧/, code: "07-03-05", name: "脉搏血氧测量设备", cls: "II" },
  { re: /体温|额温|耳温/, code: "07-03-04", name: "体温测量设备", cls: "II" },
  { re: /内窥镜|内镜|胃镜|肠镜/, not: /胶囊|超声|眼科|妇科/, code: "06-14-03", name: "电子内窥镜", cls: "II" },
  { re: /注射针|注射器|输液针|穿刺针/, code: "14-01-06", name: "注射针", cls: "III" },
  { re: /隐形眼镜|角膜接触镜/, code: "", name: "角膜接触镜", cls: "III" },
  { re: /口罩/, code: "14-13-04", name: "外科口罩", cls: "II" },
  { re: /义齿|假牙/, code: "17-06-04", name: "定制式义齿", cls: "II" },
  { re: /髋关节|膝关节|骨板|骨钉|椎间融合器/, code: "", name: "骨科植入物", cls: "III" },
  { re: /冠脉支架|心脏支架|血管支架/, code: "", name: "血管支架", cls: "III" },
  { re: /起搏器|除颤器/, code: "", name: "心脏节律植入设备", cls: "III" },
  { re: /透析|血液净化/, code: "", name: "血液透析设备", cls: "III" },
  { re: /激光治疗|射频消融|微波消融|超声刀|高频电刀/, code: "", name: "有源手术治疗设备", cls: "III" }
];

function aliasFor(text) {
  for (const a of ALIASES) {
    if (a.re.test(text) && !(a.not && a.not.test(text))) return a;
  }
  return null;
}

export function classify(rawText) {
  const text = String(rawText || "").trim();
  const low = text.toLowerCase();
  if (text.length < 3) {
    return { ok: false, error: "Give me a product description in at least a few words." };
  }

  const top = rank(text);
  const best = top[0];
  const alias = aliasFor(text);
  const bestBand = alias ? alias.cls : best ? ROMAN[best.item.t] || "II" : null;
  const top3 = top.slice(0, 3);
  const unanimous = top3.length === 3 && top3.every((x) => (ROMAN[x.item.t] || "") === (ROMAN[top3[0].item.t] || ""));

  const isIvd = SIGNALS.ivd.test(text) || (best && best.item.s === "ivd");
  const isImplant = SIGNALS.implant.test(text);
  const isActiveTreat = SIGNALS.activeTreat.test(text) && /治疗|手术|切割|凝血|消融/.test(text);
  const isWellness = SIGNALS.wellness.test(text) && !SIGNALS.disease.test(text);
  const isSoftware = SIGNALS.software.test(text);

  let band = "II";
  let reason = "Clinical intended use with patient contact lands in Class II on the current description.";
  let source = "default";

  if (isIvd) {
    if (SIGNALS.blood.test(text)) {
      band = "III";
      reason = "An IVD reagent that names an infectious, tumour, genetic or transplant marker sits in the Class III IVD group.";
    } else {
      band = "II";
      reason = "An IVD reagent outside blood screening and the Class III marker list reads as Class II.";
    }
    source = "ivd-rule";
  } else if (isImplant) {
    band = "III";
    reason = "Implanted or long-term indwelling contact is an explicit Class III trigger.";
    source = "implant-rule";
  } else if (isActiveTreat) {
    band = "III";
    reason = "An active treatment device that delivers energy or acts inside the body carries Class III evidence expectations.";
    source = "active-rule";
  } else if (isWellness) {
    band = "NONE";
    reason = "Wellness purpose and wellness claims with no disease language keep it outside device scope on this description.";
    source = "wellness-rule";
  } else if (alias) {
    band = alias.cls;
    reason = `The description reads as ${alias.name}, which a reviewer would place in Class ${alias.cls}.`;
    source = "family";
  } else if (best && best.score >= 6 && bestBand) {
    band = bestBand;
    reason = `The closest catalogue entry is ${best.item.c} ${best.item.n}, which the catalogue places in Class ${bestBand}.`;
    source = unanimous ? "catalogue-unanimous" : "catalogue";
  }

  if (best && best.score >= 12 && bestBand && HIGH_RISK_WORDS.test(text)) {
    const order = { NONE: 0, I: 1, II: 2, III: 3 };
    if (order[bestBand] > order[band]) {
      band = bestBand;
      reason = `Text and the closest catalogue entry (${best.item.c} ${best.item.n}) both point to Class ${bestBand}.`;
      source = "catalogue-override";
    }
  }

  const confidence = unanimous && best && best.score >= 10 ? "high" : best && best.score >= 6 ? "medium" : "low";
  const gaps = [...(GAP_LIBRARY[band] || GAP_LIBRARY.II)];
  if (isSoftware && band !== "NONE") gaps.splice(2, 0, "Software research: algorithm description, validation and cybersecurity");
  if (SIGNALS.sterile.test(text) && band !== "NONE") gaps.splice(2, 0, "Sterilization validation and sterile barrier packaging");
  if (SIGNALS.monitor.test(text) && band !== "NONE") gaps.splice(2, 0, "Clinical accuracy data against a reference measurement");

  return {
    ok: true,
    band,
    bandLabel: {
      I: "Class I · record filing",
      II: "Class II · registration",
      III: "Class III · registration",
      NONE: "Outside device scope on this description"
    }[band],
    category: band === "NONE" ? null : alias ? { code: alias.code || "—", name: alias.name, class: alias.cls } : best ? { code: best.item.c, name: best.item.n, class: ROMAN[best.item.t] || "" } : null,
    confidence,
    source,
    reason,
    gaps: gaps.slice(0, 4),
    near: (alias
      ? [{ code: alias.code || "—", name: alias.name, class: alias.cls, score: "rule" }]
      : []
    ).concat(
      top3
        .filter((x) => !alias || x.item.c !== alias.code)
        .map((x) => ({ code: x.item.c, name: x.item.n, class: ROMAN[x.item.t] || "", score: Math.round(x.score) }))
    ).slice(0, 3),
    signals: { isIvd, isImplant, isActiveTreat, isWellness, isSoftware }
  };
}

export function textReply(result) {
  if (!result.ok) return result.error;
  const lines = [];
  lines.push(`First pass: ${result.bandLabel}.`);
  if (result.category) lines.push(`Closest catalogue entry: ${result.category.code} ${result.category.name}${result.category.class ? ` (Class ${result.category.class})` : ""}.`);
  lines.push(result.reason);
  lines.push("");
  lines.push("What a reviewer will ask for first:");
  result.gaps.slice(0, 3).forEach((g, i) => lines.push(`${i + 1}. ${g}`));
  lines.push("");
  lines.push("Not a regulatory opinion. Send the intended use in one sentence and I will narrow it.");
  return lines.join("\n");
}
