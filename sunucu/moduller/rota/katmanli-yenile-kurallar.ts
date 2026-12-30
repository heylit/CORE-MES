// 5693: hiç başlamamış çok katmanlı emre yürürlükteki rotalar uygulanırken yeni patlatmanın düğümleri emirdeki düğümlerle eşlenir. Düğüm yolu
// bileşen sırasıyla değişir; eş, eşlenmiş üst parçanın altındaki aynı malzemedir. Parça başka bir üst parçanın altına geçmişse çıktığı yerdeki
// düğümle eşlenir: iş emirleri ve emirde elle verilen ayarları onunla gider.
export interface EslemeDugumu {
  dugum: string;
  malzemeId: number;
  ust: string | null;
  // Üst parçada bu parçayı tüketen adımın operasyonu; kökte null.
  tuketenOperasyon: number | null;
}
export type DugumEslemesi =
  // esler: emirde kalan yeni düğüm -> emirdeki düğüm. tasinan: esler'den, başka üst parçanın altına geçen yeni düğümler. giren: emre ilk kez giren düğümler. cikan: emirden çıkan düğümler. disarida: emre girmeyen en üst yeni düğümler.
  | { esler: Map<string, string>; tasinan: string[]; giren: string[]; cikan: string[]; disarida: string[] }
  | { belirsiz: number }
  // Hâlâ kullanılan parçanın yürürlükteki rotası kalkmış: patlatma onu satın alınan malzeme sayardı.
  | { rotasiz: number };

interface Agaclar {
  // emirde: eski patlatmanın emirde adımı olan düğümleri. bilesenler: düğümün rotasındaki malzemeler (rotalı ya da rotasız).
  eski: readonly EslemeDugumu[]; yeni: readonly EslemeDugumu[]; emirde: ReadonlySet<string>;
  eskiBilesenler: ReadonlyMap<string, ReadonlySet<number>>; yeniBilesenler: ReadonlyMap<string, ReadonlySet<number>>;
}
// Bir yerden çıkıp tek başka yere giren parça taşınmıştır; onun alt parçaları da yeni yerinde yeniden eşlenir. Birden çok yer varsa elle verilen
// ayarın hangisine gideceği bilinemez.
export function dugumleriEslestir(g: Agaclar): DugumEslemesi {
  const malzemesi = (l: readonly EslemeDugumu[]) => new Map(l.map((x) => [x.dugum, x.malzemeId]));
  const [eskide, yenide] = [malzemesi(g.eski), malzemesi(g.yeni)];
  const tasinan = new Map<string, string>();
  for (;;) {
    const r = agaciEsle(g, tasinan);
    if ('rotasiz' in r) return r;
    const yerleri = r.giren.map((d) => {
      const m = yenide.get(d)!;
      return { m, giren: r.giren.filter((x) => yenide.get(x) === m), cikan: r.cikan.filter((x) => eskide.get(x) === m) };
    }).filter((x) => x.cikan.length > 0);
    const tek = yerleri.find((x) => x.giren.length === 1 && x.cikan.length === 1 && !r.sayilamayan.has(x.m));
    if (tek === undefined) {
      const { belirsiz = yerleri[0]?.m, sayilamayan: _, ...esleme } = r;
      return belirsiz === undefined ? esleme : { belirsiz };
    }
    tasinan.set(tek.giren[0]!, tek.cikan[0]!);
  }
}

// belirsiz: karşılığı bilinemeyen ilk parça. Taşınan bir üst parçanın altındaysa üst parça eşlenince belirsizliği kalkar; bu yüzden eşleme sürer.
// O zamana dek parça ve altındakiler (sayilamayan) emre kaç yerden girdiği bilinmediği için taşınmış sayılmaz.
function agaciEsle(g: Agaclar, tasinan: ReadonlyMap<string, string>): (Extract<DugumEslemesi, { giren: string[] }> & { belirsiz?: number; sayilamayan: Set<number> }) | { rotasiz: number } {
  const cocuklari = (l: readonly EslemeDugumu[], ust: string) => l.filter((x) => x.ust === ust);
  const eskiMalzemesi = new Map(g.eski.map((x) => [x.dugum, x.malzemeId]));
  // Emrin bir yerinde malzeme olarak duran parça: başka bir üst parçanın altında yeni çıkarsa üretileceği mi alınacağı mı bilinemez.
  const malzemeOlan = new Set([...g.emirde].flatMap((d) => {
    const uretilen = new Set(cocuklari(g.eski, d).filter((x) => g.emirde.has(x.dugum)).map((x) => x.malzemeId));
    return [...(g.eskiBilesenler.get(d) ?? [])].filter((m) => !uretilen.has(m));
  }));
  const esler = new Map<string, string>([['0', '0']]);
  const giren: string[] = [], disarida: string[] = [];
  const sira = ['0'];
  let belirsiz: number | undefined;
  const sayilamayan = new Set<number>();
  const belirsizKal = (l: readonly EslemeDugumu[]) => {
    belirsiz ??= l[0]!.malzemeId;
    for (const x of g.yeni) if (l.some((y) => x.dugum === y.dugum || x.dugum.startsWith(`${y.dugum}.`))) sayilamayan.add(x.malzemeId);
  };
  for (let ust = sira.shift(); ust !== undefined; ust = sira.shift()) {
    const eskiUst = esler.get(ust), yeniler = cocuklari(g.yeni, ust), eskiler = eskiUst === undefined ? [] : cocuklari(g.eski, eskiUst);
    for (const x of eskiler) {
      if (g.emirde.has(x.dugum) && g.yeniBilesenler.get(ust)?.has(x.malzemeId) === true && !yeniler.some((y) => y.malzemeId === x.malzemeId)) return { rotasiz: x.malzemeId };
    }
    for (const m of new Set(yeniler.map((x) => x.malzemeId))) {
      const gelen = yeniler.filter((x) => x.malzemeId === m && tasinan.has(x.dugum));
      for (const x of gelen) { esler.set(x.dugum, tasinan.get(x.dugum)!); sira.push(x.dugum); }
      const [n, o] = [yeniler.filter((x) => x.malzemeId === m && !gelen.includes(x)), eskiler.filter((x) => x.malzemeId === m)];
      const es = new Map(n.flatMap((x) => { const e = o.find((y) => y.tuketenOperasyon === x.tuketenOperasyon); return e === undefined ? [] : [[x, e] as const]; }));
      const [kalanYeni, kalanEski] = [n.filter((x) => !es.has(x)), o.filter((x) => ![...es.values()].includes(x))];
      if (kalanYeni.length === 1 && kalanEski.length === 1) { es.set(kalanYeni[0]!, kalanEski[0]!); kalanYeni.pop(); }
      const halleri = new Set(o.map((x) => g.emirde.has(x.dugum)));
      if (kalanYeni.length > 0) {
        if (o.length === 0) {
          // Eskiden rotası olmadığı için malzeme olarak alınan parça sonradan rota kazansa da emre girmez.
          if (eskiUst !== undefined && g.eskiBilesenler.get(eskiUst)?.has(m) === true) { disarida.push(...kalanYeni.map((x) => x.dugum)); continue; }
          if (malzemeOlan.has(m)) { belirsizKal(n); continue; }
        } else if (halleri.size > 1 || (halleri.has(true) && kalanEski.length > 0)) { belirsizKal(n); continue; }
      }
      for (const x of n) {
        const e = es.get(x);
        if (e !== undefined ? !g.emirde.has(e.dugum) : halleri.has(false)) { disarida.push(x.dugum); continue; }
        if (e === undefined) giren.push(x.dugum); else esler.set(x.dugum, e.dugum);
        sira.push(x.dugum);
      }
    }
  }
  const kalan = new Set(esler.values());
  return { ...(belirsiz === undefined ? {} : { belirsiz }), sayilamayan, esler, tasinan: [...tasinan.keys()], giren, disarida, cikan: [...eskiMalzemesi.keys()].filter((d) => g.emirde.has(d) && !kalan.has(d)) };
}
