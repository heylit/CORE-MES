import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { IsMerkezleriCevabi, IstasyonlarCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { RaciCevabi, RaciHarfi, RaciSureci } from '#paylasilan/sozlesme/kisiler.ts';
import { DurumKutusu, kisaParca, Rozet, Secim, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ModulTablosu, useAdresSuzgeci, type TabloCipi } from './ModulTablosu.tsx';

// İstasyonlar > Sorumluluk (3974 a): kisiler modülünün sorumluluk matrisini (RACI) seçili iş merkezi ya da istasyon için
// salt okunur gösterir. Matris kisiler'indir; bu modül onun ekranını ithal edemez (aynı kat, ADR 0006), yalnız ucunu okur.
// Düzenleme Personel > Sorumluluk'tadır; düzenleyebilene bağlantı gösterilir.
const HARFLER: Record<RaciHarfi, { ad: string; ton: RozetTonu }> = {
  R: { ad: 'Yapan', ton: 'tamam' }, A: { ad: 'Onaylayan', ton: 'uyari' }, C: { ad: 'Danışılan', ton: 'bilgi' }, I: { ad: 'Bilgilendirilen', ton: 'pasif' },
};
const SUREC_ADI: Record<RaciSureci, string> = {
  uretim: 'Üretim', plan: 'Plan', kalite: 'Kalite', tedarik: 'Tedarik', finans: 'Finans', bakim: 'Bakım ve mühendislik', diger: 'Diğer',
};
const SURECLER = Object.keys(SUREC_ADI) as RaciSureci[];
const KISI_GOSTER = 3;

interface Sorumlu { harf: RaciHarfi; ozel: boolean }
type Satir =
  | { tur: 'faaliyet'; k: string; surec: RaciSureci; ad: string; aciklama: string | null; roller: ReadonlyMap<number, Sorumlu> }
  // Son satır rollerin kişileridir; süreç süzgecinde de kalır ki sorumlunun kim olduğu okunsun.
  | { tur: 'kisiler'; k: string };

// Seçim değeri: '' tesis, 'm<id>' iş merkezi, 'i<id>' istasyon.
function sorguMetni(kapsam: string): string {
  const no = Number(kapsam.slice(1));
  if (kapsam.startsWith('m') && no > 0) return `?isMerkeziId=${String(no)}`;
  if (kapsam.startsWith('i') && no > 0) return `?istasyonId=${String(no)}`;
  return '';
}

const anahtari = (r: Satir) => r.k;
const sureci = (r: Satir) => (r.tur === 'faaliyet' ? SUREC_ADI[r.surec] : 'Rollerin kişileri');
const FAALIYET: Sutun<Satir> = {
  anahtar: 'ad', baslik: 'Faaliyet', sabit: 'sol', csv: (r) => (r.tur === 'faaliyet' ? r.ad : 'Kişiler'),
  hucre: (r) => (r.tur === 'kisiler' ? 'Kişiler' : r.aciklama ? <span>{r.ad}<small className="tc-ist-ipucu tc-ist-blok">{r.aciklama}</small></span> : r.ad),
};
const SUREC: Sutun<Satir> = { anahtar: 'surec', baslik: 'Süreç', kirilmaz: true, hucre: (r) => (r.tur === 'faaliyet' ? SUREC_ADI[r.surec] : null) };

function rolSutunu(rol: RaciCevabi['roller'][number]): Sutun<Satir> {
  const adlar = rol.kisiler.map((k) => k.ad);
  const metin = (s: Sorumlu) => `${HARFLER[s.harf].ad}${s.ozel ? ' (bu kapsama özel)' : ''}`;
  return {
    anahtar: `rol-${String(rol.id)}`, baslik: `${rol.ad} (${String(adlar.length)} kişi)`,
    csv: (r) => { if (r.tur === 'kisiler') return adlar.join(', '); const s = r.roller.get(rol.id); return s ? metin(s) : null; },
    hucre: (r) => {
      if (r.tur === 'kisiler') {
        if (adlar.length === 0) return null;
        return (
          <span title={adlar.join(', ')}>
            {rol.kisiler.slice(0, KISI_GOSTER).map((k) => <span key={k.id} className="tc-ist-blok">{k.ad}</span>)}
            {adlar.length > KISI_GOSTER && <small className="tc-ist-ipucu">+{adlar.length - KISI_GOSTER}</small>}
          </span>
        );
      }
      const s = r.roller.get(rol.id);
      if (!s) return null;
      return <span className="tc-ist-rozetler"><Rozet ton={HARFLER[s.harf].ton}>{`${s.harf} ${HARFLER[s.harf].ad}`}</Rozet>{s.ozel && <small className="tc-ist-ipucu">bu kapsama özel</small>}</span>;
    },
  };
}

export function Sorumluluk() {
  const duzenleyebilir = (useOturum().data?.islemler ?? []).includes('kisiler.raci-yaz');
  const [kapsam, kapsamYaz] = useState('');
  const [suzgec, suzgecYaz] = useAdresSuzgeci();
  const veri = useQuery({ queryKey: anahtarlar.sorumluluk(kapsam), queryFn: () => api.get<RaciCevabi>(`/raci${sorguMetni(kapsam)}`) });
  const kapsamlar = useQuery({
    queryKey: anahtarlar.sorumluluk('kapsamlar'),
    queryFn: async () => {
      const [m, i] = await Promise.all([api.get<IsMerkezleriCevabi>('/is-merkezleri'), api.get<IstasyonlarCevabi>('/istasyonlar')]);
      return { merkezler: m.isMerkezleri.filter((x) => x.aktif), istasyonlar: i.istasyonlar.filter((x) => x.aktif) };
    },
  });
  const m = veri.data;
  // Hiç harfi olmayan rol sütun açmaz.
  const roller = useMemo(() => { const dolu = new Set((m?.hucreler ?? []).filter((h) => h.harf !== null).map((h) => h.rolId)); return (m?.roller ?? []).filter((r) => dolu.has(r.id)); }, [m]);
  const satirlar = useMemo((): Satir[] => {
    if (!m || roller.length === 0) return [];
    // Anahtar kapsamı taşır: başka kapsamın matrisi gelince satırlar "değişti" diye boyanmaz.
    const faaliyetler = m.faaliyetler.filter((f) => f.aktif).map((f): Satir => ({
      tur: 'faaliyet', k: `${kapsam}:${String(f.id)}`, surec: f.surec, ad: f.ad, aciklama: f.aciklama,
      roller: new Map(m.hucreler.flatMap((h) => (h.faaliyetId === f.id && h.harf !== null ? [[h.rolId, { harf: h.harf, ozel: kapsam !== '' && h.kaynak === 'kapsam' }]] : []))),
    }));
    if (faaliyetler.length === 0) return [];
    const sira = (r: Satir) => (r.tur === 'faaliyet' ? SURECLER.indexOf(r.surec) : SURECLER.length);
    return [...faaliyetler.sort((a, b) => sira(a) - sira(b)), { tur: 'kisiler', k: `${kapsam}:kisiler` }];
  }, [m, roller, kapsam]);
  const sutunlar = useMemo(() => [FAALIYET, ...roller.map(rolSutunu), SUREC], [roller]);

  const surecCipi = (surec: RaciSureci): TabloCipi<Satir> => ({
    deger: surec, baslik: SUREC_ADI[surec], uyar: (r) => r.tur === 'kisiler' || r.surec === surec, sayi: satirlar.filter((r) => r.tur === 'faaliyet' && r.surec === surec).length,
  });
  const kapsamSecimi = (
    <Secim etiket="Kapsam" value={kapsam} onChange={(o) => { kapsamYaz(o.target.value); }} secenekler={[
      { deger: '', baslik: 'Tesis geneli' },
      ...(kapsamlar.data?.merkezler ?? []).map((x) => ({ deger: `m${String(x.id)}`, baslik: `İş merkezi: ${x.kod} ${x.ad}` })),
      ...(kapsamlar.data?.istasyonlar ?? []).map((x) => ({ deger: `i${String(x.id)}`, baslik: `İstasyon: ${x.kod} ${x.ad}` })),
    ]} />
  );
  const yapanlar = (l: ReadonlyMap<number, Sorumlu>) => {
    const adlar = roller.filter((r) => l.get(r.id)?.harf === 'R').map((r) => r.ad);
    return adlar.length === 0 ? null : `Yapan: ${adlar.join(', ')}`;
  };
  if (veri.isError) return <>{kapsamSecimi}<DurumKutusu durum="hata" yenile={() => { void veri.refetch(); }} /></>;
  return (
    <>
      <ModulTablosu<Satir>
        ad="Sorumluluk matrisi" anahtar="istasyonlar-sorumluluk" satirlar={satirlar} sutunlar={sutunlar} satirAnahtari={anahtari} yerTutucu="Faaliyet, kişi"
        sol={kapsamSecimi} sabitSira yukleniyor={veri.isPending} cip={suzgec} cipDegistir={suzgecYaz}
        cipler={[{ deger: '', baslik: 'Hepsi', uyar: () => true, sayi: satirlar.filter((r) => r.tur === 'faaliyet').length }, ...SURECLER.map(surecCipi)]}
        gruplar={[{ anahtar: 'surec', baslik: 'Süreç', yol: (r) => [sureci(r)] }]} varsayilanGrup="surec"
        bosMesaj="Bu kapsamda henüz sorumluluk yazılmamış. Matris Personel > Sorumluluk'ta yazılır."
        kisa={(r) => ({
          baslik: kisaParca(r.tur === 'faaliyet' ? r.ad : 'Kişiler', 'ad'), alt: [kisaParca(r.tur === 'faaliyet' ? SUREC_ADI[r.surec] : null, 'surec')],
          satirlar: r.tur === 'faaliyet' ? [[kisaParca(yapanlar(r.roller))]] : [],
        })}
      />
      <p className="tc-ist-ipucu">
        Bilgi amaçlıdır, yetki vermez.{kapsam !== '' && ' Kapsamda yazılmamış hücre tesis matrisinden gelir.'}
        {duzenleyebilir && <> <Link to="/personel/raci">Personel'de düzenle</Link></>}
      </p>
    </>
  );
}
