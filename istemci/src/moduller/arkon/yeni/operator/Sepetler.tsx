import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi as sayiYaz } from '../cekirdek/bicim.ts';
import { adimMalzemesiniIste, CikanSepet, EtiketSatiri, useAdimMalzemeSayilari, useIsMalzemeDurumu, useIstasyonSepetiSayilari } from '../../baglanti.ts';
import './sepet-tupleri.css';

// Malzemeyi açanlar hangi yöne bakıldığını söyler; içeriği terminal gösterir (Malzeme görünümü).
export type MalzemeYonu = 'gelen' | 'cikan';
type Acan = (yon: MalzemeYonu) => void;

// Gelen önceki istasyonun ürettiğidir (teslim al), çıkan burada üretilendir (sonraki istasyona). Çip iki sayıyı söyler.
export function Sepetler({ istasyon, emirId, ac }: { istasyon: string; emirId: number | null; ac: Acan }) {
  const { istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  const sayi = useIstasyonSepetiSayilari(istasyonId, emirId);
  if (istasyonId === null || emirId === null || sayi === null) return null;
  return (
    <button type="button" className="tc-ay1-malzeme-cip" data-ton={sayi.gelen > 0 ? 'bilgi' : undefined} onClick={() => ac('gelen')}>
      <Simge ad="layers" boyut="k" /><span>Sepet</span><b>Gelen {sayi.gelen} · Çıkan {sayi.cikan}</b>
    </button>
  );
}

// 1337 a: adım bitince biten emrin çıkan sepeti "İş emri tamamlandı" özetinin içindedir ("Sonraki istasyona"); ayrı pencere açılmaz.
// Terminal bu arada sıradaki işe geçse de özet biten emrin parçasını gösterir.
export function BitenSepet({ istasyon, emirId }: { istasyon: string; emirId: number }) {
  const { istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  return istasyonId === null ? null : <CikanSepet istasyonId={istasyonId} uretimEmriId={emirId} />;
}

// 4564 a (C): Malzeme görünümünün başında iki tüp. Giren: elde (istasyondaki girdinin kaç adete yettiği) ve gelecek (önceki istasyonda bekleyen
// ve yoldaki); Çıkan: teslim edildi (bu istasyondan giden, yoldaki dahil) ve bekliyor (burada üretilmiş, verilmemiş). İkisi de hedef
// ölçeğindedir, soldan dolar.
// Elde kalan işe yetmiyorsa sayı uyarı renginde, eksik adet ipucunda ve okunan adda. Okunamayan sayı "—" yazar, sıfır uydurulmaz; okunamayan parça çizilmez.
type Parca = { c: 'elde' | 'gelecek' | 'edilen' | 'bekleyen'; ad: string; n: number | null; eksik?: number | null };
const TUP_YONU = {
  gelen: { ad: 'Giren', simge: 'download' },
  cikan: { ad: 'Çıkan', simge: 'upload' },
} as const;

function Tup({ yon, hedef, parcalar, kucuk = false, ince = false }: { yon: 'gelen' | 'cikan'; hedef: number; parcalar: Parca[]; kucuk?: boolean; ince?: boolean }) {
  const t = TUP_YONU[yon];
  let x = 0;
  const dolgu = parcalar.map((p) => {
    const w = p.n === null || !(hedef > 0) ? 0 : Math.max(0, Math.min(100 - x, (p.n / hedef) * 100));
    const r = <rect key={p.c} data-c={p.c} x={x} y="0" width={w} height="10" />;
    x += w;
    return r;
  });
  const ozet = parcalar.map((p) => `${p.ad.toLocaleLowerCase('tr-TR')} ${p.n === null ? 'okunamadı' : sayiYaz(p.n)}${p.eksik ? ` (${sayiYaz(p.eksik)} eksik)` : ''}`).join(', ');
  return (
    <div className="tc-sp-tup tc-ay1-tup" data-yon={yon} data-kucuk={kucuk || undefined} data-ince={ince || undefined} role="group" aria-label={`${t.ad}: ${ozet}`}>
      <span className="tc-sp-tup-ad"><Simge ad={t.simge} boyut="k" /><span>{t.ad}</span></span>
      <span className="tc-sp-tup-cubuk" aria-hidden="true"><svg viewBox="0 0 100 10" preserveAspectRatio="none">{dolgu}</svg></span>
      <span className="tc-sp-tup-lejant">
        {parcalar.map((p) => (
          <span key={p.c} data-c={p.c} data-eksik={p.eksik ? '' : undefined} title={p.eksik ? `Kalan işe ${sayiYaz(p.eksik)} adet eksik (gelecek hariç)` : undefined}>
            <i aria-hidden="true" />{p.ad}
            <b className="tc-ay1-mono">{p.n === null ? '—' : sayiYaz(p.n)}</b>
            {p.eksik && (kucuk || ince) ? <small className="tc-sp-tup-eksik">{sayiYaz(p.eksik)} eksik</small> : null}
          </span>
        ))}
      </span>
    </div>
  );
}

export function SayacTupleri({ istasyon, emirId, opNo, urunKodu, hedef }: { istasyon: string; emirId: number; opNo: number | null; urunKodu: string | null; hedef: number }) {
  const { durum, istasyonId } = useIsMalzemeDurumu(istasyon, emirId, opNo);
  const s = useIstasyonSepetiSayilari(istasyonId, emirId, urunKodu);
  const y = durum?.yetme ?? null;
  return (
    <div className="tc-sp-tupler">
      <Tup yon="gelen" hedef={hedef} ince parcalar={[
        { c: 'elde', ad: 'Elde', n: y?.adetlik ?? null, eksik: y && y.adetlik < y.kalanAdet ? y.kalanAdet - y.adetlik : null },
        { c: 'gelecek', ad: 'Gelecek', n: s?.gelenAdet ?? null },
      ]} />
      <Tup yon="cikan" hedef={hedef} ince parcalar={[
        { c: 'edilen', ad: 'Edildi', n: s?.edilenAdet ?? null },
        { c: 'bekleyen', ad: 'Bekliyor', n: s?.cikanAdet ?? null },
      ]} />
      {/* 4569 a: basılan ve toplam etiket; Etiketler penceresini açar. */}
      {istasyonId === null ? null : <EtiketSatiri istasyonId={istasyonId} uretimEmriId={emirId} urunKodu={urunKodu} />}
    </div>
  );
}

// 4646: Rota sekmesinde adımın satırındaki küçük tüp (Giren: Elde, Gelecek; Çıkan: Edildi, Bekliyor); sayacın altındaki tüplerle aynı
// tanım ve okuma, adımın istasyonu için. Okunamayan (kapsam dışı istasyon dahil) ya da istasyonu olmayan adımda "—" yazar, çizilmez.
// `etiketli`: tüpün adı (Giren, Çıkan) yazılır; tabloda başlık sütundadır, telefonun adım listesinde tüpün kendisindedir.
export function AdimTupu({ yon, istasyonId, emirId, opNo, urunKodu, hedef, etiketli = false }: { yon: 'gelen' | 'cikan'; istasyonId: number | null; emirId: number; opNo: number; urunKodu: string | null; hedef: number; etiketli?: boolean }) {
  const s = useAdimMalzemeSayilari(istasyonId, emirId, opNo, urunKodu);
  const t = TUP_YONU[yon];
  const on = etiketli ? `${t.ad} ` : '';
  if (s === undefined) return <span className="tc-ay1-rs-tup-yok" aria-label={`${t.ad}: okunuyor`}>{on}…</span>;
  if (s === null) return <span className="tc-ay1-rs-tup-yok" aria-label={`${t.ad}: okunamadı`} title="Okunamadı ya da kapsamınız dışında">{on}—</span>;
  const parcalar: Parca[] = yon === 'gelen'
    ? [{ c: 'elde', ad: 'Elde', n: s.elde, eksik: s.eksik }, { c: 'gelecek', ad: 'Gelecek', n: s.gelecek }]
    : [{ c: 'edilen', ad: 'Edildi', n: s.edildi }, { c: 'bekleyen', ad: 'Bekliyor', n: s.bekliyor }];
  return <Tup yon={yon} hedef={hedef} parcalar={parcalar} kucuk={!etiketli} ince={etiketli} />;
}

// 4646 D2 (kart a): rotadaki adımdan Malzeme iste. Okut paneli Malzeme iste bölümünde açılır: adımın en kısıtlı girdisi seçili, teslim yeri
// adımın istasyonu, Adet ilk değeri kalan iş için eksik adet. Girdisi bilinmeyen ya da okunamayan (kapsam dışı) adımda düğme yoktur;
// bitmiş adımda kapalıdır ve nedenini yazar (Arayüz ön bakışı). Sayılar tüplerle aynı okumadan gelir.
export function AdimMalzemeIste({ istasyonId, emirId, opNo, urunKodu, bitti, etiket }: { istasyonId: number | null; emirId: number; opNo: number; urunKodu: string | null; bitti: boolean; etiket: string }) {
  const s = useAdimMalzemeSayilari(istasyonId, emirId, opNo, urunKodu);
  const g = s?.girdi ?? null;
  if (istasyonId === null || g === null) return null;
  const ad = `OP ${String(opNo)} için malzeme iste`;
  if (bitti) {
    return (
      <span className="tc-ay1-rs-iste">
        <Dugme simge="plus" disabled aria-label={`${ad}: adım bitti`}>Malzeme iste</Dugme><small>Adım bitti</small>
      </span>
    );
  }
  return (
    <span className="tc-ay1-rs-iste">
      <Dugme simge="plus" aria-label={ad} title={`${g.kod ?? g.ad ?? 'Girdi'} · adımın istasyonuna`}
        onClick={() => adimMalzemesiniIste({ malzemeId: g.malzemeId, kod: g.kod, istasyonId, birAdet: g.birAdet, birim: g.birim, adet: s?.eksik ?? null, etiket })}>
        Malzeme iste
      </Dugme>
    </span>
  );
}
