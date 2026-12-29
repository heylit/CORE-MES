import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { KendiGonderdi, ONAY_DONEMLERI, OnaylarCevabi, OnaySatiri, OnaySonucu } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import { islemAdi } from '#paylasilan/islem-adlari.ts';
import type { VekaletlerCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Kart, KurulImzasiYuvasi, Rozet, Simge, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { tarihMetni, tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { modulAdi, modulSimgesi } from './gorunum.ts';
import { kisaOnay } from './kisa-onay.tsx';
import './onaylar.css';

// 4455 (B Pano, kullanıcı 13.12 19:10Z): üstte modül kutuları, ortada bekleyen tablo, altta Vekaletlerim ve Son kararlar.
// Satırlar kişinin kendi onay görevleridir; satıra basınca kaydın onay ekranı açılır.

const SONUC: Record<OnaySonucu, { ad: string; ton: RozetTonu }> = {
  onaylandi: { ad: 'Onaylandı', ton: 'tamam' }, reddedildi: { ad: 'Reddedildi', ton: 'hata' }, 'geri-cekildi': { ad: 'Geri çekildi', ton: 'pasif' },
  kapandi: { ad: 'Kapandı', ton: 'pasif' },
};
const sonucu = (s: OnaySatiri) => SONUC[s.sonuc ?? 'kapandi'];

type Donem = `${(typeof ONAY_DONEMLERI)[number]}` | 'hepsi';
const DONEMLER: readonly { deger: Donem; baslik: string }[] = [
  { deger: '30', baslik: 'Son 30 gün' }, { deger: '90', baslik: '90 gün' }, { deger: '365', baslik: '1 yıl' }, { deger: 'hepsi', baslik: 'Tümü' },
];
const GECIKME_GUNU = 3;
const SON_KARAR_SAYISI = 5;

const gunFarki = (iso: string, simdi: number): number => Math.max(0, Math.floor((simdi - Date.parse(iso)) / 86_400_000));
const beklemeMetni = (iso: string, simdi: number): string => {
  const g = gunFarki(iso, simdi);
  return g === 0 ? 'Bugün' : `${String(g)} gündür`;
};
const kararVeren = (s: OnaySatiri): string | null =>
  s.kararVerenAdi === null ? null : s.vekaletenAdi === null ? s.kararVerenAdi : `${s.kararVerenAdi} (vekaleten, ${s.vekaletenAdi} adına)`;

// 4663: kişinin kendi gönderdiği kayıt. Kararı başkası verecekse satır sayıya girmez (sunucu sayar).
const KENDI: Record<KendiGonderdi, { ad: string; ton: RozetTonu; aciklama: string }> = {
  onaylayabilir: { ad: 'Siz gönderdiniz', ton: 'bilgi', aciklama: 'Bu kaydı siz gönderdiniz; onay yetkiniz olduğu için kararı siz de verebilirsiniz.' },
  'baskasi-onaylar': {
    ad: 'Siz gönderdiniz, başka biri onaylamalı', ton: 'pasif',
    aciklama: 'Bu kaydı siz gönderdiniz; kararı başka bir onaycı verir. Bekleyen sayınıza girmez.',
  },
};
export const KendiRozeti = ({ kendi }: { kendi: KendiGonderdi }) => (
  <span className="tc-onay-kendi" title={KENDI[kendi].aciklama}><Rozet ton={KENDI[kendi].ton}>{KENDI[kendi].ad}</Rozet></span>
);
// Sayaç, kutular ve modül çipleri aynı kuralı izler: başkasının karar vereceği kendi satırı sayılmaz.
const sayilir = (s: OnaySatiri): boolean => s.kendiGonderdi !== 'baskasi-onaylar';

const KAYIT: Sutun<OnaySatiri> = {
  anahtar: 'kayit', baslik: 'Onay', kartTamSatir: true,
  hucre: (s) => (
    <span className="tc-onay-kayit">
      <b>{s.baslik}</b>
      {s.metin !== null && <span className="tc-onay-not">{s.metin}</span>}
      {s.kendiGonderdi !== null && <KendiRozeti kendi={s.kendiGonderdi} />}
    </span>
  ),
  csv: (s) => (s.kendiGonderdi === null ? s.baslik : `${s.baslik} (${KENDI[s.kendiGonderdi].ad})`),
};
const MODUL: Sutun<OnaySatiri> = {
  anahtar: 'modul', baslik: 'Modül', kirilmaz: true, kartRozet: true,
  hucre: (s) => <span className="tc-onay-modul"><Simge ad={modulSimgesi(s.modul)} boyut="k" />{modulAdi(s.modul)}</span>, csv: (s) => modulAdi(s.modul),
};
const GIT: Sutun<OnaySatiri> = {
  anahtar: 'git', baslik: '', eylem: true, sabit: 'sag', csv: false, hucre: (s) => (s.yol === null ? null : <Simge ad="chev-right" boyut="k" />),
};

function bekleyenSutunlari(simdi: number): Sutun<OnaySatiri>[] {
  return [
    KAYIT, MODUL,
    { anahtar: 'geldi', baslik: 'Geldi', kirilmaz: true, hucre: (s) => tarihSaatMetni(s.geldi) },
    {
      anahtar: 'bekliyor', baslik: 'Bekliyor', kirilmaz: true,
      hucre: (s) => <Rozet ton={gunFarki(s.geldi, simdi) >= GECIKME_GUNU ? 'uyari' : 'bilgi'}>{beklemeMetni(s.geldi, simdi)}</Rozet>,
      csv: (s) => gunFarki(s.geldi, simdi),
    },
    GIT,
  ];
}
const GECMIS_SUTUNLARI: Sutun<OnaySatiri>[] = [
  KAYIT, MODUL,
  { anahtar: 'geldi', baslik: 'Geldi', kirilmaz: true, hucre: (s) => tarihSaatMetni(s.geldi) },
  { anahtar: 'kapandi', baslik: 'Karar', kirilmaz: true, hucre: (s) => tarihSaatMetni(s.kapandi) },
  { anahtar: 'durum', baslik: 'Sonuç', kirilmaz: true, hucre: (s) => <Rozet ton={sonucu(s).ton}>{sonucu(s).ad}</Rozet>, csv: (s) => sonucu(s).ad },
  { anahtar: 'karar-veren', baslik: 'Karar veren', hucre: kararVeren, csv: (s) => kararVeren(s) ?? '' },
  GIT,
];

function useOnaylar(durum: 'bekleyen' | 'gecmis', donem: Donem) {
  const gun = durum === 'gecmis' && donem !== 'hepsi' ? `&gun=${donem}` : '';
  return useQuery({ queryKey: ['bildirim', 'onaylar', durum, donem], queryFn: () => api.get<OnaylarCevabi>(`/bildirimler/onaylar?durum=${durum}${gun}`) });
}

const enEskiOnce = (satirlar: readonly OnaySatiri[]): OnaySatiri[] => [...satirlar].sort((a, b) => a.geldi.localeCompare(b.geldi) || a.id - b.id);

function ModulKutulari({ satirlar, secili, sec, simdi }: { satirlar: readonly OnaySatiri[]; secili: string; sec: (m: string) => void; simdi: number }) {
  const moduller = [...new Set(satirlar.map((s) => s.modul))];
  if (moduller.length === 0) return null;
  return (
    <div className="tc-onay-ozet" role="group" aria-label="Modüllere göre bekleyen">
      {moduller.map((m) => {
        const bu = satirlar.filter((s) => s.modul === m);
        const sayilan = bu.filter(sayilir);
        const baskasinda = bu.length - sayilan.length;
        const enEski = sayilan.length === 0 ? null : Math.max(...sayilan.map((s) => gunFarki(s.geldi, simdi)));
        return (
          <button key={m} type="button" className="tc-onay-ozet-kutu" aria-pressed={secili === m} onClick={() => sec(secili === m ? '' : m)}>
            <Simge ad={modulSimgesi(m)} />
            <span className="tc-onay-ozet-ad">{modulAdi(m)}</span>
            <b className="mono">{String(sayilan.length)}</b>
            {enEski !== null && <span className="tc-onay-not tc-onay-ozet-eski">{enEski === 0 ? 'en eski bugün' : `en eski ${String(enEski)} gün`}</span>}
            {baskasinda > 0 && <span className="tc-onay-not">{`${String(baskasinda)} başkasında`}</span>}
          </button>
        );
      })}
    </div>
  );
}

function ModulCipleri({ satirlar, secili, sec }: { satirlar: readonly OnaySatiri[]; secili: string; sec: (m: string) => void }) {
  const moduller = [...new Set(satirlar.map((s) => s.modul))];
  if (moduller.length < 2) return null;
  return (
    <FiltreCipleri etiket="Modül" secili={secili} sec={sec} secenekler={[
      { deger: '', baslik: `Tümü ${String(satirlar.length)}` },
      ...moduller.map((m) => ({ deger: m, baslik: `${modulAdi(m)} ${String(satirlar.filter((s) => s.modul === m).length)}` })),
    ]} />
  );
}

// Vekalet uçlarını bu işlemlerden birini taşıyan okur (4456 V1 genişletir); öteki onaycıda istek atılmaz.
const VEKALET_GORME = ['satin-alma.onayla', 'satin-alma.planlama-onayi', 'satin-alma.ayar', 'belge-merkezi.yonetim-yayimla'];

function Vekaletlerim() {
  const git = useNavigate();
  const { data: kullanici } = useOturum();
  const gorur = kullanici?.islemler.some((i) => VEKALET_GORME.includes(i)) ?? false;
  const v = useQuery({ queryKey: ['kisiler', 'vekaletler'], queryFn: () => api.get<VekaletlerCevabi>('/kisiler/vekaletler'), enabled: gorur });
  if (!gorur) {
    return <Kart baslik="Vekaletlerim"><p className="tc-onay-not">Şimdilik yalnız satın alma, izin ve prosedür yayımlama onayları devredilir.</p></Kart>;
  }
  const gecerli = (v.data?.vekaletler ?? []).filter((x) => x.durum === 'etkin' || x.durum === 'planli');
  return (
    <Kart baslik="Vekaletlerim" sag={<Dugme simge="user-plus" onClick={() => { void git('/onaylar/vekaletler'); }}>Vekalet ver</Dugme>}>
      {v.isError ? <DurumKutusu durum="hata" yenile={() => { void v.refetch(); }} /> : gecerli.length === 0 ? (
        <p className="tc-onay-not">{v.isPending ? 'Yükleniyor…' : 'Etkin ya da planlı vekalet yok.'}</p>
      ) : (
        <ul className="tc-onay-liste">
          {gecerli.map((x) => (
            <li key={x.id}>
              <b>{`${x.veren.ad} → ${x.vekil.ad}`}</b>
              <span>{islemAdi(x.islem)}</span>
              <span>{`${tarihMetni(x.baslangic)} – ${tarihMetni(x.bitis)}`}</span>
              <Rozet ton={x.durum === 'etkin' ? 'tamam' : 'bilgi'}>{x.durum === 'etkin' ? 'Etkin' : 'Planlı'}</Rozet>
            </li>
          ))}
        </ul>
      )}
    </Kart>
  );
}

function SonKararlar() {
  const git = useNavigate();
  const g = useOnaylar('gecmis', '30');
  const son = (g.data?.kayitlar ?? []).slice(0, SON_KARAR_SAYISI);
  return (
    <Kart baslik="Son kararlar" sag={<Dugme simge="clock" onClick={() => { void git('/onaylar/gecmis'); }}>Bütün geçmiş</Dugme>}>
      {g.isError ? <DurumKutusu durum="hata" yenile={() => { void g.refetch(); }} /> : son.length === 0 ? (
        <p className="tc-onay-not">{g.isPending ? 'Yükleniyor…' : 'Son 30 günde kapanan onayın yok.'}</p>
      ) : (
        <ul className="tc-onay-liste">
          {son.map((x) => (
            <li key={x.id}><b>{x.baslik}</b><span>{kararVeren(x) ?? modulAdi(x.modul)}</span><Rozet ton={sonucu(x).ton}>{sonucu(x).ad}</Rozet></li>
          ))}
        </ul>
      )}
    </Kart>
  );
}

function Sayfa({ children }: { children: ReactNode }) {
  return <div className="tc-onay-sayfa">{children}</div>;
}

export function BekleyenOnaylar() {
  const d = useOnaylar('bekleyen', 'hepsi');
  const git = useNavigate();
  const [arama, aramaYaz] = useSearchParams();
  const kurul = Number(arama.get('kurul'));
  const [modul, modulYaz] = useState('');
  const simdi = Date.now();
  const hepsi = enEskiOnce(d.data?.kayitlar ?? []);
  const satirlar = hepsi.filter((s) => modul === '' || s.modul === modul);
  const bekleyen = d.data?.sayaclar.bekleyen ?? 0;
  const baskasinda = hepsi.filter((s) => !sayilir(s)).length;
  const sayacMetni = baskasinda === 0 ? `${String(bekleyen)} bekliyor` : `${String(bekleyen)} bekliyor · ${String(baskasinda)} başkasında`;
  return (
    <Sayfa>
      <Kart baslik="Bekleyen onaylar" sag={<Rozet ton={bekleyen === 0 ? 'pasif' : 'uyari'}>{sayacMetni}</Rozet>}>
        {d.isError ? <DurumKutusu durum="hata" yenile={() => { void d.refetch(); }} /> : (
          <>
            <ModulKutulari satirlar={hepsi} secili={modul} sec={modulYaz} simdi={simdi} />
            <Tablo
              etiket="Bekleyen onaylar" kisa={kisaOnay} sutunlar={bekleyenSutunlari(simdi)} satirlar={satirlar} yukleniyor={d.isPending} satirAnahtari={(s) => s.id}
              bosMesaj="Bekleyen onayın yok." satirSec={(s) => { if (s.yol !== null) void git(s.yol); }} arac={{ csv: { ad: 'bekleyen-onaylar' } }}
            />
          </>
        )}
      </Kart>
      {kurul > 0 && <KurulImzasiYuvasi id={kurul} kapat={() => { aramaYaz({}); }} />}
      <div className="tc-onay-alt">
        <Vekaletlerim />
        <SonKararlar />
      </div>
    </Sayfa>
  );
}

export function OnayGecmisi() {
  const [donem, donemYaz] = useState<Donem>('30');
  const d = useOnaylar('gecmis', donem);
  const git = useNavigate();
  const [modul, modulYaz] = useState('');
  const hepsi = d.data?.kayitlar ?? [];
  const satirlar = hepsi.filter((s) => modul === '' || s.modul === modul);
  return (
    <Sayfa>
      <Kart baslik="Onay geçmişi">
        {d.isError ? <DurumKutusu durum="hata" yenile={() => { void d.refetch(); }} /> : (
          <Tablo
            etiket="Onay geçmişi" sutunlar={GECMIS_SUTUNLARI} satirlar={satirlar} yukleniyor={d.isPending} satirAnahtari={(s) => s.id}
            bosMesaj="Bu dönemde kapanan onayın yok." satirSec={(s) => { if (s.yol !== null) void git(s.yol); }}
            arac={{
              sol: <><FiltreCipleri etiket="Dönem" secenekler={DONEMLER} secili={donem} sec={donemYaz} /><ModulCipleri satirlar={hepsi} secili={modul} sec={modulYaz} /></>,
              csv: { ad: 'onay-gecmisi' },
            }}
          />
        )}
      </Kart>
    </Sayfa>
  );
}

// D3'e kadar vekalet ekranı Satın Alma > Onaylar'dadır; bu bölüm oraya götürür.
export function OnayVekaletleri() {
  const git = useNavigate();
  return (
    <Sayfa>
      <Kart baslik="Vekaletler">
        <p className="tc-onay-not">Şimdilik yalnız satın alma, izin ve prosedür yayımlama onayları devredilir. Vekalet ekranı Satın Alma onaylarının içinde.</p>
        <div className="tc-onay-vekalet-ac"><Dugme simge="users" onClick={() => { void git('/satin-alma/onaylar?bolum=vekalet'); }}>Vekaletleri aç</Dugme></div>
      </Kart>
    </Sayfa>
  );
}
