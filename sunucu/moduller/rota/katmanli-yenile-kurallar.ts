// 5693: hiç başlamamış çok katmanlı emre yürürlükteki rotalar uygulanırken yeni patlatmanın düğümleri emirdeki düğümlerle eşlenir. Düğüm yolu
// bileşen sırasıyla değişir; eş, eşlenmiş üst parçanın altındaki aynı malzemedir.
export interface EslemeDugumu {
  dugum: string;
  malzemeId: number;
  ust: string | null;
  // Üst parçada bu parçayı tüketen adımın operasyonu; kökte null.
  tuketenOperasyon: number | null;
}
export type DugumEslemesi =
  // esler: emirde kalan yeni düğüm -> emirdeki düğüm. giren: emre ilk kez giren düğümler. cikan: emirden çıkan düğümler. disarida: emre girmeyen en üst yeni düğümler.
  | { esler: Map<string, string>; giren: string[]; cikan: string[]; disarida: string[] }
  | { belirsiz: number }
  // Hâlâ kullanılan parçanın yürürlükteki rotası kalkmış: patlatma onu satın alınan malzeme sayardı.
  | { rotasiz: number };

// emirde: eski patlatmanın emirde adımı olan düğümleri. bilesenler: düğümün rotasındaki malzemeler (rotalı ya da rotasız).
export function dugumleriEslestir(g: {
  eski: readonly EslemeDugumu[]; yeni: readonly EslemeDugumu[]; emirde: ReadonlySet<string>;
  eskiBilesenler: ReadonlyMap<string, ReadonlySet<number>>; yeniBilesenler: ReadonlyMap<string, ReadonlySet<number>>;
}): DugumEslemesi {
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
  for (let ust = sira.shift(); ust !== undefined; ust = sira.shift()) {
    const eskiUst = esler.get(ust), yeniler = cocuklari(g.yeni, ust), eskiler = eskiUst === undefined ? [] : cocuklari(g.eski, eskiUst);
    for (const x of eskiler) {
      if (g.emirde.has(x.dugum) && g.yeniBilesenler.get(ust)?.has(x.malzemeId) === true && !yeniler.some((y) => y.malzemeId === x.malzemeId)) return { rotasiz: x.malzemeId };
    }
    for (const m of new Set(yeniler.map((x) => x.malzemeId))) {
      const [n, o] = [yeniler.filter((x) => x.malzemeId === m), eskiler.filter((x) => x.malzemeId === m)];
      const es = new Map(n.flatMap((x) => { const e = o.find((y) => y.tuketenOperasyon === x.tuketenOperasyon); return e === undefined ? [] : [[x, e] as const]; }));
      const [kalanYeni, kalanEski] = [n.filter((x) => !es.has(x)), o.filter((x) => ![...es.values()].includes(x))];
      if (kalanYeni.length === 1 && kalanEski.length === 1) { es.set(kalanYeni[0]!, kalanEski[0]!); kalanYeni.pop(); }
      const halleri = new Set(o.map((x) => g.emirde.has(x.dugum)));
      if (kalanYeni.length > 0) {
        if (o.length === 0) {
          // Eskiden rotası olmadığı için malzeme olarak alınan parça sonradan rota kazansa da emre girmez.
          if (eskiUst !== undefined && g.eskiBilesenler.get(eskiUst)?.has(m) === true) { disarida.push(...kalanYeni.map((x) => x.dugum)); continue; }
          if (malzemeOlan.has(m)) return { belirsiz: m };
        } else if (halleri.size > 1 || (halleri.has(true) && kalanEski.length > 0)) return { belirsiz: m };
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
  return { esler, giren, disarida, cikan: [...eskiMalzemesi.keys()].filter((d) => g.emirde.has(d) && !kalan.has(d)) };
}
