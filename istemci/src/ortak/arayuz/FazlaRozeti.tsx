import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { fazlaMetni, fazlaMiktari, gidisFazlasiAciklamasi, gidisFazlasiMetni } from '#paylasilan/fazla-miktari.ts';
import type { FasonGidisFazlasi, FazlaAyrintisiCevabi, FazlaDogruGovdesi, FazlaHareketi, FazlaOzeti, FazlaSorgusu, SatisFazlaDogruGovdesi, SatisFazlaSorgusu } from '#paylasilan/sozlesme/fazla.ts';
import { api, hataIletisi } from '../veri/api.ts';
import { useKorumaliKomut } from '../veri/korumali-komut.ts';
import { useYetki } from '../veri/yetki.ts';
import { tarihMetni, tarihSaatMetni } from '../veri/zaman-metni.ts';
import { Girdi } from './Alan.tsx';
import { useBildirim } from './Bildirim.tsx';
import { Dugme } from './Dugme.tsx';
import { DurumKutusu } from './DurumKutusu.tsx';
import { Pencere } from './Pencere.tsx';
import { Rozet } from './Rozet.tsx';
import { Simge } from './Simge.tsx';
import './fazla.css';

// 4827: siparişten fazla gelen, sevk edilen ya da fason dönüşünde fazlası bildirilen miktarın rozeti ve penceresi. Satın alma, mal kabul,
// depo işleri, satış siparişi ve sevkiyat aynı parçayı çizer ki aynı kalem her yerde aynı sayıyı göstersin.
const sayi = (m: string | number): string => Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 4 });

const FazlaEtiketi = ({ ozet }: { ozet: FazlaOzeti }) => <Rozet ton={ozet.durum === 'acik' ? 'uyari' : 'pasif'}>{fazlaMetni(ozet)}</Rozet>;

// Gidiş aşımının "Fazla doğru"su yoktur: gönderirken onaylanır, önceki adımın sayımı girilince kendiliğinden kalkar.
export const GidisFazlasi = ({ g }: { g: FasonGidisFazlasi }) => (
  <span className="tc-fazla-gidis">
    <Rozet ton={g.onay === null ? 'uyari' : 'pasif'}>{gidisFazlasiMetni(g)}</Rozet>
    <small>{gidisFazlasiAciklamasi(g, g.onay === null ? null : tarihSaatMetni(g.onay.zaman))}</small>
  </span>
);

export type FazlaHedefi = FazlaSorgusu | SatisFazlaSorgusu;
// Yalnız bu fark hedefe bağlıdır: ayrıntı ucu ve okuyanları (okuyamayana rozet basılmaz), kabul edebilen, yazılar ve yenilenen veri.
const GELEN = {
  yol: '/stok/fazla', okuyanlar: ['stok.giris', 'stok.geri-al', 'plan.planlama-oku', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'], onay: 'stok.geri-al',
  gerceklesen: 'Gelen', yenile: [['stok']], yetkisiz: 'Düzeltmeyi ya da kabulü mal kabul düzeltme yetkisi olan kişi yapar.',
  duzelt: 'Yanlış yazıldıysa belgeyi açıp düzeltin; fazla kendiliğinden kalkar.', dogruysa: 'Gerçekten fazla geldiyse "Fazla doğru" deyin.',
} as const;
const SEVK = {
  yol: '/sevkiyat/fazla', okuyanlar: ['sevkiyat.oku', 'siparisler.oku'], onay: 'sevkiyat.is-yaz',
  gerceklesen: 'Sevke alınan', yenile: [['sevkiyat'], ['siparisler', 'siparis']], yetkisiz: 'Düzeltmeyi ya da kabulü sevk işi yazma yetkisi olan kişi yapar.',
  duzelt: 'Yanlış yazıldıysa sevk işini iptal edip doğru adetle yeniden açın; fazla kendiliğinden kalkar.', dogruysa: 'Gerçekten fazla sevk ediliyorsa "Fazla doğru" deyin.',
} as const;
type Taraf = typeof GELEN | typeof SEVK;
const tarafi = (h: FazlaHedefi): Taraf => ('satisSatirId' in h ? SEVK : GELEN);
// `hedef` verilmezse rozet yalnız yazıdır. Rozet tablo satırında da durur: basış satırın kendi tıklamasına geçmez.
export function FazlaRozeti({ ozet, hedef, ad, degisti }: { ozet: FazlaOzeti | null | undefined; hedef?: FazlaHedefi | undefined; ad?: string; degisti?: () => void }) {
  const [acik, acikYaz] = useState(false);
  const okur = useYetki().herhangi(...(hedef === undefined ? GELEN : tarafi(hedef)).okuyanlar);
  if (ozet == null) return null;
  if (hedef === undefined || !okur) return <span className="tc-fazla"><FazlaEtiketi ozet={ozet} /></span>;
  return (
    <span className="tc-fazla" onClick={(e) => { e.stopPropagation(); }}>
      <button type="button" className="tc-fazla-dugme" aria-haspopup="dialog" aria-label={`${ad === undefined ? '' : `${ad}: `}${fazlaMetni(ozet)}. Ayrıntı`} onClick={() => { acikYaz(true); }}>
        <FazlaEtiketi ozet={ozet} /><Simge ad="chev-right" boyut="k" />
      </button>
      {acik && <FazlaPenceresi hedef={hedef} kapat={() => { acikYaz(false); }} {...(degisti === undefined ? {} : { degisti })} />}
    </span>
  );
}

const BILDIRIM_NOTU = 'Bildirilen parça stoğa girmedi; yalnız dönüş belgesinde kayıtlı.';
const IS_DURUMU = { havuzda: 'araç bekliyor', planlandi: 'araca verildi', yolda: 'yolda', tamamlandi: 'teslim edildi' } as const;
function SevkHareketi({ h, sevk, siparisNo, acilir }: { h: FazlaHareketi; sevk: NonNullable<FazlaHareketi['sevk']>; siparisNo: string | null; acilir: boolean }) {
  // Çıkışı yapılmış ama aracı kapatılmamış iş hâlâ "araç bekliyor" görünmesin.
  const aracta = sevk.is?.durum === 'yolda' || sevk.is?.durum === 'tamamlandi';
  const durum = sevk.cikti && !aracta ? 'depodan çıktı' : sevk.is === null ? 'depo çıkışı bekliyor' : IS_DURUMU[sevk.is.durum];
  return (
    <li>
      <div className="tc-fazla-hareket">
        <strong>{sayi(h.miktar)} {h.birim}</strong>
        <span>{[sevk.is === null ? (sevk.bizimArac === true ? 'Bizim araç' : 'Firma alır') : `${tarihMetni(sevk.is.tarih)} sevki`, durum].join(', ')}</span>
        {acilir && siparisNo !== null && <Link to={`/sevkiyat/tum-isler?ara=${encodeURIComponent(sevk.emirNo ?? siparisNo)}&gorunum=sevkiyat`}>Sevk işini aç</Link>}
      </div>
      <p className="tc-fazla-not">{[sevk.teslim !== null && `Teslim ${sevk.teslim}`, sevk.emirNo !== null && `Emir ${sevk.emirNo}`, tarihSaatMetni(h.zaman), h.kisiAd].filter(Boolean).join(' · ')}</p>
      {h.engel !== null && <p className="tc-fazla-not">{h.engel}</p>}
    </li>
  );
}
const HAREKET_ADI = { teslim: 'mal kabul', iade: 'tedarikçiye iade', bildirim: 'fason dönüşünde fazla bildirildi', sevk: 'sevk' } as const satisfies Record<FazlaHareketi['tur'], string>;
function Hareket({ h, siparisNo, belgeAcilir }: { h: FazlaHareketi; siparisNo: string | null; belgeAcilir: boolean }) {
  if (h.sevk !== undefined) return <SevkHareketi h={h} sevk={h.sevk} siparisNo={siparisNo} acilir={belgeAcilir} />;
  return (
    <li>
      <div className="tc-fazla-hareket">
        <strong>{h.tur === 'iade' ? '-' : ''}{sayi(h.miktar)} {h.birim}</strong>
        <span>{HAREKET_ADI[h.tur]}</span>
        {h.belgeNo !== null && h.malKabulId !== null && belgeAcilir ? <Link to={`/stok/mal-kabul/${String(h.malKabulId)}`}>{h.belgeNo} belgesini aç</Link> : h.belgeNo !== null && <span>{h.belgeNo}</span>}
      </div>
      <p className="tc-fazla-not">{[tarihSaatMetni(h.zaman), h.kisiAd].filter(Boolean).join(' · ')}</p>
      {h.engel !== null && <p className="tc-fazla-not">{h.engel}</p>}
    </li>
  );
}

function Icerik({ c, taraf, belgeAcilir, onaylar }: { c: FazlaAyrintisiCevabi; taraf: Taraf; belgeAcilir: boolean; onaylar: boolean }) {
  const o = c.ozet;
  if (o === null) return <p>Bu kalemde fazla kalmadı.</p>;
  const m = fazlaMiktari(o);
  return (
    <>
      <p className="tc-fazla-konu"><strong>{c.kalemAdi ?? 'Kalem'}</strong>{c.firmaAd !== null && <span>{c.firmaAd}</span>}</p>
      <dl className="tc-fazla-sayilar">
        {o.istenen !== null && <div><dt>Sipariş</dt><dd>{sayi(o.istenen)} {o.birim}</dd></div>}
        {o.gerceklesen !== null && <div><dt>{taraf.gerceklesen}</dt><dd>{sayi(o.gerceklesen)}{o.durum === 'karsilastirilamadi' ? '' : ` ${o.birim}`}</dd></div>}
        {o.bildirilen > 0 && <div><dt>Fason fazlası</dt><dd>{o.bildirilen} adet</dd></div>}
        {m !== null && <div data-fazla><dt>Fazla</dt><dd>{sayi(m.miktar)} {m.birim}</dd></div>}
      </dl>
      {(c.teslimler ?? []).map((t) => <p key={t.teslim}>Teslim {t.teslim}: {sayi(t.istenen)} istendi, {sayi(t.gerceklesen)} sevke alındı, {sayi(t.fazla)} fazla.</p>)}
      {o.durum === 'karsilastirilamadi' && <p className="tc-fazla-not">Gelen miktar siparişin biriminde ({o.birim}) yazılmamış; fazla olup olmadığı hesaplanamıyor.</p>}
      {o.bildirilen > 0 && <p className="tc-fazla-not">{BILDIRIM_NOTU}</p>}
      {o.durum === 'kabul' && o.kabul !== null && <p>Fazla kabul edildi: {[o.kabul.kisiAd, tarihSaatMetni(o.kabul.zaman)].filter(Boolean).join(', ')}.{o.kabul.aciklama === null ? '' : ` Not: ${o.kabul.aciklama}`}</p>}
      <ul className="tc-fazla-hareketler" aria-label="Fazlayı oluşturan kayıtlar">{c.hareketler.map((h) => <Hareket key={h.anahtar} h={h} siparisNo={c.belgeNo} belgeAcilir={belgeAcilir} />)}</ul>
      {o.durum === 'acik' && !onaylar && <p className="tc-fazla-not">{taraf.yetkisiz}</p>}
      {o.durum === 'acik' && onaylar && <p className="tc-fazla-not">{c.hareketler.some((h) => h.tur !== 'iade' && h.engel === null) ? `${taraf.duzelt} ` : ''}{taraf.dogruysa}</p>}
    </>
  );
}

// `degisti`: fazlayı kendi verisinde taşıyan ekran (satın alma) kabulden sonra onu yeniden okur.
export function FazlaPenceresi({ hedef, kapat, degisti }: { hedef: FazlaHedefi; kapat: () => void; degisti?: () => void }) {
  const yetki = useYetki();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [not, notYaz] = useState('');
  const taraf = tarafi(hedef);
  const anahtar = [taraf === SEVK ? 'sevkiyat' : 'stok', 'fazla', hedef] as const;
  const sorgu = new URLSearchParams(Object.entries(hedef).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])));
  const l = useQuery({ queryKey: anahtar, queryFn: () => api.get<FazlaAyrintisiCevabi>(`${taraf.yol}?${sorgu.toString()}`) });
  const komut = useKorumaliKomut<FazlaDogruGovdesi | SatisFazlaDogruGovdesi, FazlaAyrintisiCevabi>({
    gonder: (g, deneme) => api.post<FazlaAyrintisiCevabi>(`${taraf.yol}/dogru`, g, deneme),
    onSuccess: async () => {
      bildir('tamam', 'Fazla kabul edildi.');
      degisti?.();
      kapat();
      await Promise.all(taraf.yenile.map((queryKey) => istemci.invalidateQueries({ queryKey })));
    },
    // Fazla bu arada değiştiyse pencere yeni sayıyı gösterir; kişi ona bakıp yeniden karar verir.
    onError: (h) => { bildir('hata', hataIletisi(h, 'Kaydedilemedi; yeniden deneyin.')); void l.refetch(); },
  });
  const c = l.data;
  const onaylar = c?.ozet?.durum === 'acik' && yetki.var(taraf.onay);
  return (
    <Pencere acik kapat={kapat} baslik={c?.belgeNo == null ? 'Fazla' : `${c.belgeNo}: fazla`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.isPending}>Kapat</Dugme>
          {c && onaylar && <Dugme tur="birincil" simge="check" yukleniyor={komut.isPending}
            onClick={() => { komut.mutate({ ...hedef, fazla: c.ozet?.fazla ?? null, bildirimIdler: c.bildirimIdler, ...(not.trim() === '' ? {} : { aciklama: not.trim() }) }); }}>Fazla doğru</Dugme>}
        </>
      )}>
      <div className="tc-fazla-pencere">
        {l.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(l.error, 'Fazla okunamadı.')} yenile={() => void l.refetch()} />
          : c === undefined ? <DurumKutusu durum="yukleniyor" /> : <Icerik c={c} taraf={taraf} onaylar={onaylar} belgeAcilir={taraf === SEVK ? yetki.var('sayfa.sevkiyat') : yetki.herhangi('sayfa.stok', 'stok.giris', 'stok.geri-al')} />}
        {onaylar && <Girdi etiket="Not (isteğe bağlı)" value={not} maxLength={500} onChange={(e) => { notYaz(e.target.value); }} />}
      </div>
    </Pencere>
  );
}
