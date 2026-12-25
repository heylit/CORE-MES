// Sevkiyat · Hafta (4316): haftanın yedi günü tek bakışta; her günde Gidecek ve Gelecek ayrı kartlarla, gün başlığında sayılar ve
// plan durumu. Başlığa basınca o günün planı açılır. Geçmiş günden kalmış açık iş ayrı "Gecikmiş" bölümündedir, gün sütununda değil.
// 899 px ve altında günler alt alta açılır kapanır; bugün açık gelir. Havuzdaki iş başka güne sürüklenir ya da kartın "Taşı" menüsüyle
// taşınır (dokunmatikte ve klavyede menü).
import { useMemo, useState, type DragEvent, type MouseEvent } from 'react';
import type { HaftaDurumu, HaftaGunu, HaftaOgesi, HaftaPlani, KalemYonu } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, Menu, Rozet, Simge, useBildirim, type MenuOgesi, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { bugun as bugunGetir, gunKaydir } from './bicim.ts';
import { useFazlaSevkOnayi } from './FazlaSevkOnayi.tsx';
import { haftaGorunumu, hedefPasifNedeni, tasinabilirMi } from './hafta-gorunumu.ts';
import { haftaGunu, kisaTarih } from './tum-isler.ts';
import { IsBulunamadi, useHafta, useIsTasi, usePlanaAl, useYetki } from './veri.ts';
import './hafta.css';

const GUN_KISA = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const PLAN: Record<HaftaGunu['plan'], { ad: string; ton: RozetTonu }> = {
  yok: { ad: 'Plan yok', ton: 'pasif' }, taslak: { ad: 'Taslak', ton: 'uyari' }, onayli: { ad: 'Onaylı', ton: 'tamam' },
};
const DURUM: Record<HaftaDurumu, { ad: string; ton: RozetTonu; cizgi?: true }> = {
  'plana-alinacak': { ad: 'Plana alınacak', ton: 'uyari' },
  'hazir-olunca': { ad: 'Hazır olunca', ton: 'pasif', cizgi: true },
  planda: { ad: 'Planda', ton: 'bilgi' },
  aracta: { ad: 'Araçta', ton: 'bilgi' },
  yolda: { ad: 'Yolda', ton: 'tamam' },
  depoda: { ad: 'Depoda bekliyor', ton: 'uyari' },
  tamamlandi: { ad: 'Tamamlandı', ton: 'tamam' },
};
const YON: Record<KalemYonu, { ad: string; simge: 'upload' | 'download' }> = { gidis: { ad: 'Gidecek', simge: 'upload' }, gelis: { ad: 'Gelecek', simge: 'download' } };
const YONLER: readonly KalemYonu[] = ['gidis', 'gelis'];
const tasimaAdi = (o: HaftaOgesi): string | null => (o.tasima !== 'firma' ? null : o.yon === 'gidis' ? 'Firma alır' : 'Firma getirir');
const miktar = (o: HaftaOgesi): string | null => (o.adet === null ? null : `${Number(o.adet).toLocaleString('tr-TR')} ${o.birim ?? ''}`.trim());

interface Tasima { ogeler: MenuOgesi[]; basla: () => void; bitir: () => void }
const SURUKLE_TURU = 'application/x-tmi-sevk-isi';

function Kart({ o, secim, tasi }: { o: HaftaOgesi; secim?: { secili: boolean; degistir: () => void }; tasi?: Tasima | undefined }) {
  const d = DURUM[o.durum];
  const t = tasimaAdi(o);
  const m = miktar(o);
  return (
    <li className="tc-hf-kart" data-yon={o.yon} data-gecikti={o.gecikti || undefined} data-tasinir={tasi ? true : undefined}
      draggable={tasi ? true : undefined} title={tasi ? 'Sürükleyip başka güne bırakın' : undefined}
      onDragStart={tasi ? (e) => { e.dataTransfer.setData(SURUKLE_TURU, o.anahtar); e.dataTransfer.effectAllowed = 'move'; tasi.basla(); } : undefined}
      onDragEnd={tasi?.bitir}>
      {secim && <input type="checkbox" className="tc-hf-sec" aria-label={`${o.parca ?? o.firmaAd ?? 'Kalem'} seç`} checked={secim.secili} onChange={secim.degistir} />}
      <span className="tc-hf-kart-yon" title={YON[o.yon].ad}><Simge ad={YON[o.yon].simge} boyut="k" /></span>
      <span className="tc-hf-kart-govde">
        <b className="tc-hf-firma" title={o.firmaAd ?? undefined}>{o.firmaAd ?? 'Firma yok'}</b>
        <span className="tc-hf-parca" title={o.parca ?? undefined}>{o.parca ?? 'Parça yok'}</span>
        {secim && o.istenenTarih && <span className="tc-hf-alt">istenen {kisaTarih(o.istenenTarih)}</span>}
        {(m || o.belge || t) && (
          <span className="tc-hf-alt">
            {m && <span className="mono tc-hf-miktar">{m}</span>}
            {o.belge && <span className="mono" title={o.belge}>{o.belge}</span>}
            {t && <span className="tc-hf-tasima">{t}</span>}
          </span>
        )}
        {!secim && <span className="tc-hf-rozet">
          <Rozet ton={d.ton} {...(d.cizgi ? { gorunum: 'cizgi' as const } : {})}>{d.ad}</Rozet>
          {o.gecikti && o.gun && <span className="tc-hf-gecikti">{kisaTarih(o.gun)} günüydü</span>}
          {tasi && <span className="tc-hf-tasi tc-hf-menu-yeri" onClickCapture={menuYeriAc}><Menu etiket={`${o.parca ?? o.firmaAd ?? 'İş'}: başka güne taşı`} simge="calendar" ogeler={tasi.ogeler} /></span>}
        </span>}
      </span>
    </li>
  );
}
const Liste = ({ ogeler, bos, tasi }: { ogeler: HaftaOgesi[]; bos: string; tasi: (o: HaftaOgesi) => Tasima | undefined }) =>
  ogeler.length === 0 ? <p className="tc-hf-bos">{bos}</p> : <ul className="tc-hf-liste">{ogeler.map((o) => <Kart key={o.anahtar} o={o} tasi={tasi(o)} />)}</ul>;

// Açılır liste düğmenin altına sığmazsa yukarı açılır ve dar ekranda üst çubuğu örter (Arayüz 4316 D3 tur 1 madde 2): ekranın alt
// yarısındaki düğme açılmadan önce görünümün üstüne kaydırılır, liste altına açılır.
export function menuYeriAc(e: MouseEvent<HTMLElement>): void {
  const kap = e.currentTarget;
  if (kap.getBoundingClientRect().top > window.innerHeight / 3) kap.scrollIntoView?.({ block: 'start' });
}

export const haftaBasi = (iso: string): string => gunKaydir(iso, -haftaGunu(iso));

export function haftaAdi(bas: string): string {
  const son = gunKaydir(bas, 6);
  const [, a1, g1] = bas.split('-').map(Number);
  const [y2, a2, g2] = son.split('-').map(Number);
  return a1 === a2 ? `${g1}–${g2} ${AYLAR[(a2 ?? 1) - 1]} ${y2}` : `${g1} ${AYLAR[(a1 ?? 1) - 1]} – ${g2} ${AYLAR[(a2 ?? 1) - 1]} ${y2}`;
}

export function HaftaPanosu({ gunuAc }: { gunuAc: (tarih: string) => void }) {
  const [bas, setBas] = useState(() => haftaBasi(bugunGetir()));
  const [yonler, setYonler] = useState<ReadonlySet<KalemYonu>>(() => new Set(YONLER));
  const sorgu = useHafta(bas);
  const veri = sorgu.data?.baslangic === bas ? sorgu.data : undefined;
  const bugun = veri?.bugun ?? bugunGetir();
  const gunler = useMemo<HaftaGunu[]>(
    () => veri?.gunler ?? Array.from({ length: 7 }, (_, i) => ({ tarih: gunKaydir(bas, i), plan: 'yok' as const, aracSayisi: 0 })),
    [veri, bas],
  );
  const gorunum = useMemo(() => haftaGorunumu(veri?.ogeler ?? [], gunler, yonler), [veri, gunler, yonler]);
  const yonAc = (y: KalemYonu) => {
    const k = new Set(yonler);
    if (k.has(y)) k.delete(y); else k.add(y);
    if (k.size > 0) setYonler(k);
  };
  const yetki = useYetki();
  const planaAl = usePlanaAl();
  const { bildir } = useBildirim();
  const [secili, setSecili] = useState<ReadonlySet<string>>(new Set());
  const secDegistir = (a: string) => setSecili((k) => { const y = new Set(k); if (y.has(a)) y.delete(a); else y.add(a); return y; });
  const seritSecili = gorunum.serit.filter((o) => secili.has(o.anahtar));
  const fazlaSevk = useFazlaSevkOnayi();
  const guneAl = async (g: HaftaGunu, i: number) => {
    const anahtarlar = seritSecili.map((o) => o.anahtar);
    try {
      const c = await fazlaSevk.sor((fazlaOnayi) => planaAl.mutateAsync({ anahtarlar, tarih: g.tarih, erkenGerekce: null, fazlaOnayi }));
      if (c === null) return;
      setSecili(new Set());
      if (c.isIdleri.length > 0) bildir('tamam', `${String(c.isIdleri.length)} kalem ${GUN_KISA[i] ?? ''} ${kisaTarih(g.tarih)} gününe alındı.`);
      // K3: noktası olmayan firmanın kalemi serbest kalır, iş açılmaz; kullanıcı noktayı tanımlayınca günün planından alır.
      for (const u of c.uyarilar ?? []) bildir('uyari', u);
      if (c.noktasiz.length > 0) bildir('hata', `${String(c.noktasiz.length)} kalemin firmasının sevk noktası yok; kalem bekleme listesinde, noktayı tanımlayıp günün planından alın.`);
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Plana alınamadı'));
    }
  };
  const gunMenusu: MenuOgesi[] = gunler.map((g, i) => ({
    anahtar: g.tarih, baslik: `${GUN_KISA[i] ?? ''} ${kisaTarih(g.tarih)}${g.tarih === bugun ? ' (bugün)' : ''}`, simge: 'calendar',
    pasif: g.tarih < bugun || g.plan === 'onayli',
    ...(g.tarih < bugun ? { pasifNedeni: 'Geçmiş gün' } : g.plan === 'onayli' ? { pasifNedeni: 'Plan onaylı' } : {}),
    sec: () => { void guneAl(g, i); },
  }));
  const isTasi = useIsTasi();
  const [suruklenen, setSuruklenen] = useState<HaftaOgesi | null>(null);
  const planOf = (tarih: string | null): HaftaPlani | null => gunler.find((g) => g.tarih === tarih)?.plan ?? null;
  const tasi = (o: HaftaOgesi, g: HaftaGunu) => {
    if (o.isId === null || o.gun === null || hedefPasifNedeni(o, g, bugun) !== null) return;
    const i = gunler.indexOf(g);
    isTasi.mutate({ isId: o.isId, kaynak: o.gun, hedef: g.tarih }, {
      // Taslak planda duran iş güncellemede planın gününde kalır (sunucu kuralı); kullanıcıya nedeni söylenir.
      onSuccess: (is) => is.tarih === g.tarih
        ? bildir('tamam', `${o.parca ?? o.firmaAd ?? 'İş'} ${GUN_KISA[i] ?? ''} ${kisaTarih(g.tarih)} gününe taşındı.`)
        : bildir('hata', 'İş günün planında olduğu için günü değişmedi; önce günün planından çıkarın.'),
      onError: (h) => bildir('hata', h instanceof IsBulunamadi ? h.message : hataIletisi(h, 'Taşınamadı')),
    });
  };
  const tasima = (o: HaftaOgesi): Tasima | undefined => (!yetki.isYaz || !veri || !tasinabilirMi(o, planOf(o.gun))) ? undefined : {
    basla: () => setSuruklenen(o), bitir: () => setSuruklenen(null),
    ogeler: gunler.map((g, i) => {
      const neden = hedefPasifNedeni(o, g, bugun);
      return {
        anahtar: g.tarih, baslik: `${GUN_KISA[i] ?? ''} ${kisaTarih(g.tarih)}${g.tarih === bugun ? ' (bugün)' : ''}`, simge: 'calendar' as const,
        pasif: neden !== null || isTasi.isPending, ...(neden ? { pasifNedeni: neden } : {}), sec: () => tasi(o, g),
      };
    }),
  };
  const birakilir = (g: HaftaGunu) => suruklenen !== null && hedefPasifNedeni(suruklenen, g, bugun) === null;
  const birakma = (g: HaftaGunu) => ({
    onDragOver: (e: DragEvent) => { if (birakilir(g) && e.dataTransfer.types.includes(SURUKLE_TURU)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const o = suruklenen; setSuruklenen(null);
      if (o && o.anahtar === e.dataTransfer.getData(SURUKLE_TURU)) tasi(o, g);
    },
  });
  // Gün sütunu tamamlananı da sayar; başlık ikisini ayrı yazar ki sayılar tutsun.
  const yonSayisi = (y: KalemYonu, biten: boolean) => (veri?.ogeler ?? []).filter((o) => o.yon === y && (o.durum === 'tamamlandi') === biten).length;

  const baslik = (gun: HaftaGunu, i: number, gidis: number, gelis: number, dugme: boolean) => {
    const ic = (
      <>
        <span className="tc-hf-gun-ad">
          <b>{GUN_KISA[i]}</b> <span className="mono">{kisaTarih(gun.tarih)}</span>
          {gun.tarih === bugun && <span className="tc-hf-bugun">Bugün</span>}
        </span>
        <span className="tc-hf-gun-sayi">
          {yonler.has('gidis') && <span title="Gidecek" data-yon="gidis"><Simge ad="upload" boyut="k" />{veri ? gidis : '–'}</span>}
          {yonler.has('gelis') && <span title="Gelecek" data-yon="gelis"><Simge ad="download" boyut="k" />{veri ? gelis : '–'}</span>}
        </span>
        <Rozet ton={PLAN[gun.plan].ton} gorunum="cizgi">{PLAN[gun.plan].ad}{gun.aracSayisi > 0 ? ` · ${gun.aracSayisi} araç` : ''}</Rozet>
      </>
    );
    return dugme
      ? <button type="button" className="tc-hf-gun-baslik" onClick={() => gunuAc(gun.tarih)} aria-label={`${GUN_KISA[i]} ${kisaTarih(gun.tarih)} günün planını aç`}>{ic}</button>
      : <span className="tc-hf-gun-baslik">{ic}</span>;
  };
  const bolumler = (gidis: HaftaOgesi[], gelis: HaftaOgesi[], bos: string) => YONLER.filter((y) => yonler.has(y)).map((y) => (
    <div key={y} className="tc-hf-bolum" data-yon={y}>
      <span className="tc-hf-bolum-ad"><Simge ad={YON[y].simge} boyut="k" />{YON[y].ad}</span>
      <Liste ogeler={y === 'gidis' ? gidis : gelis} bos={bos} tasi={tasima} />
    </div>
  ));

  return (
    <section className="tc-hf" aria-label="Haftalık sevk planı">
      {fazlaSevk.pencere}
      <div className="tc-hf-arac">
        <div className="tc-hf-hafta">
          <Dugme simge="chev-left" aria-label="Önceki hafta" onClick={() => setBas(gunKaydir(bas, -7))} />
          <b className="tc-hf-hafta-ad">{haftaAdi(bas)}</b>
          <Dugme simge="chev-right" aria-label="Sonraki hafta" onClick={() => setBas(gunKaydir(bas, 7))} />
          <Dugme disabled={bas === haftaBasi(bugunGetir())} onClick={() => setBas(haftaBasi(bugunGetir()))}>Bu hafta</Dugme>
        </div>
        <div className="tc-hf-yonler" role="group" aria-label="Yön">
          {YONLER.map((y) => (
            <Dugme key={y} className="tc-hf-cip" data-yon={y} aria-pressed={yonler.has(y)} simge={YON[y].simge} onClick={() => yonAc(y)}>
              {YON[y].ad} <span className="mono">{veri ? yonSayisi(y, false) : '–'}</span>{yonSayisi(y, true) > 0 && <span className="tc-hf-biten">{`${String(yonSayisi(y, true))} tamamlandı`}</span>}
            </Dugme>
          ))}
        </div>
      </div>

      {veri && (
        <div className="tc-hf-serit" role="group" aria-label="Plana alınacak">
          <div className="tc-hf-serit-ust">
            <span className="tc-hf-serit-baslik"><Simge ad="layers" boyut="k" /><b>Plana alınacak</b> <span className="mono">{gorunum.serit.length}</span></span>
            <span className="tc-hf-not">Hazır, günü verilmemiş kalemler. Seçip bir güne alın; araca verme günün planında.</span>
            {yetki.isYaz && gorunum.serit.length > 0 && (
              <span className="tc-hf-menu-yeri" onClickCapture={menuYeriAc}>
                <Menu etiket="Seçilenleri güne al" metin={seritSecili.length > 0 ? `Güne al (${String(seritSecili.length)})` : 'Güne al'} simge="calendar"
                  pasif={seritSecili.length === 0 || planaAl.isPending} ogeler={gunMenusu} />
              </span>
            )}
          </div>
          {gorunum.serit.length === 0 ? <p className="tc-hf-bos">Plana alınacak kalem yok.</p> : (
            <ul className="tc-hf-liste tc-hf-liste-yatay">
              {gorunum.serit.map((o) => <Kart key={o.anahtar} o={o} {...(yetki.isYaz ? { secim: { secili: secili.has(o.anahtar), degistir: () => secDegistir(o.anahtar) } } : {})} />)}
            </ul>
          )}
        </div>
      )}

      {gorunum.gecikmis.length > 0 && (
        <div className="tc-hf-gecikmis" role="group" aria-label="Gecikmiş">
          <span className="tc-hf-serit-baslik"><Simge ad="alert" boyut="k" /><b>Gecikmiş</b> <span className="mono">{gorunum.gecikmis.length}</span></span>
          <ul className="tc-hf-liste tc-hf-liste-yatay">{gorunum.gecikmis.map((o) => <Kart key={o.anahtar} o={o} tasi={tasima(o)} />)}</ul>
        </div>
      )}

      {sorgu.isError && !veri ? (
        <DurumKutusu durum="hata" hata={sorgu.error} mesaj="Hafta yüklenemedi" yenile={() => void sorgu.refetch()} />
      ) : (
        <>
          <ol className="tc-hf-pano" aria-busy={!veri || undefined}>
            {gorunum.gunler.map(({ gun, gidis, gelis }, i) => (
              <li key={gun.tarih} className="tc-hf-sutun" data-bugun={gun.tarih === bugun || undefined} data-gecmis={gun.tarih < bugun || undefined}
                data-birakilir={birakilir(gun) || undefined} {...birakma(gun)}>
                {baslik(gun, i, gidis.length, gelis.length, true)}
                {veri && bolumler(gidis, gelis, '—')}
              </li>
            ))}
          </ol>
          <div className="tc-hf-gunler" aria-busy={!veri || undefined}>
            {gorunum.gunler.map(({ gun, gidis, gelis }, i) => (
              <details key={gun.tarih} className="tc-hf-gun" open={gun.tarih === bugun || undefined} data-gecmis={gun.tarih < bugun || undefined}>
                <summary>{baslik(gun, i, gidis.length, gelis.length, false)}</summary>
                <div className="tc-hf-gun-icerik">
                  {veri && bolumler(gidis, gelis, 'İş yok')}
                  <Dugme simge="route" onClick={() => gunuAc(gun.tarih)}>Günün planı</Dugme>
                </div>
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
