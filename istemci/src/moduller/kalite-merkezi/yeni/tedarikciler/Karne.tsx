import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { TD_DURUM_ADLARI, TD_SECILEBILIRLIK, type TdDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import {
  BilgiListesi, Dugme, Kart, kisaParca, OnayPenceresi, Pencere, Rozet, Tablo, useBildirim, useIzgaraListesi, type KisaTarif, type RozetTonu, type Sutun,
} from '../../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { sadelestir } from '../../../../ortak/veri/arama-metni.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { sayiMetni, trd } from '../bicim.ts';
import { useKmMenusu } from '../KmMenusu.tsx';
import { bugun, tedarikciNcr, tedarikciNotu, tedarikciPpm, tedarikciRiski } from '../kurallar.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { YENI_KAYIT, type Tedarikci } from '../tipler.ts';
import { Iki } from '../uygunsuzluk/ortak.tsx';
import { useKmKomutu } from '../veri.ts';
import { TedarikciFormu } from './TedarikciFormu.tsx';
import '../gostergeler/k4.css';
import '../uygunsuzluk/uygunsuzluk.css';

const SINIF_TONU: Readonly<Record<'A' | 'B' | 'C', RozetTonu>> = { A: 'tamam', B: 'uyari', C: 'hata' };
const durumTonu = (d: TdDurumu): RozetTonu => (d === 'onayli' ? 'tamam' : TD_SECILEBILIRLIK[d].siparis === 'hayir' ? 'hata' : 'uyari');

// `sinif` iki puan da yoksa null: puanı girilmemiş tedarikçi C sayılmaz.
interface KarneSatiri { s: Tedarikci; sinif: 'A' | 'B' | 'C' | null; ppm: number | null; uygunsuzluk: number; risk: string[]; durum: TdDurumu | null }
const adi = (k: KarneSatiri): string => k.s.ad ?? k.s.kod ?? '';
const sertifikalar = (k: KarneSatiri): string => (k.s.serts ?? []).join(', ');
const Bitis = ({ s }: { s: Tedarikci }) => (s.sertBitis ? <span className={s.sertBitis < bugun() ? 'tc-km-u-gec' : undefined}>{trd(s.sertBitis)}</span> : null);

const SUTUNLAR: readonly Sutun<KarneSatiri>[] = [
  { anahtar: 'ad', baslik: 'Tedarikçi', sabit: 'sol', csv: (k) => [k.s.kod, k.s.ad].filter(Boolean).join(' '), hucre: (k) => <Iki ust={<strong>{adi(k)}</strong>} alt={[k.s.kod, k.s.kategori].filter(Boolean).join(' · ')} /> },
  { anahtar: 'sinif', baslik: 'Sınıf', kirilmaz: true, csv: (k) => k.sinif, hucre: (k) => k.sinif && <Rozet ton={SINIF_TONU[k.sinif]}>{k.sinif}</Rozet> },
  { anahtar: 'risk', baslik: 'Risk', csv: (k) => k.risk.join('; '), hucre: (k) => (k.risk.length > 0 ? <span className="tc-km4-risk">{k.risk.join('; ')}</span> : null) },
  { anahtar: 'kalite', baslik: 'Kalite', hizala: 'sag', mono: true, siraDegeri: (k) => k.s.kaliteSkor ?? null, csv: (k) => k.s.kaliteSkor ?? null, hucre: (k) => k.s.kaliteSkor ?? null },
  { anahtar: 'teslimat', baslik: 'Teslimat', hizala: 'sag', mono: true, siraDegeri: (k) => k.s.teslimatSkor ?? null, csv: (k) => k.s.teslimatSkor ?? null, hucre: (k) => k.s.teslimatSkor ?? null },
  { anahtar: 'ppm', baslik: 'PPM (90 gün)', hizala: 'sag', mono: true, siraDegeri: (k) => k.ppm, csv: (k) => k.ppm, hucre: (k) => (k.ppm === null ? null : sayiMetni(k.ppm)) },
  { anahtar: 'uygunsuzluk', baslik: 'Uygunsuzluk (12 ay)', hizala: 'sag', mono: true, siraDegeri: (k) => k.uygunsuzluk, csv: (k) => k.uygunsuzluk, hucre: (k) => k.uygunsuzluk },
  { anahtar: 'sertifika', baslik: 'Sertifika bitişi', siraDegeri: (k) => k.s.sertBitis || null, suzgecMetni: (k) => (k.s.sertBitis ? trd(k.s.sertBitis) : ''), csv: (k) => [sertifikalar(k), k.s.sertBitis].filter(Boolean).join(' '), hucre: (k) => (k.s.sertBitis || sertifikalar(k) ? <Iki ust={<Bitis s={k.s} />} alt={sertifikalar(k)} /> : null) },
  { anahtar: 'durum', baslik: 'Değerlendirme', kirilmaz: true, csv: (k) => (k.durum === null ? null : TD_DURUM_ADLARI[k.durum]), hucre: (k) => k.durum && <Rozet ton={durumTonu(k.durum)}>{TD_DURUM_ADLARI[k.durum]}</Rozet> },
];
const kisa: KisaTarif<KarneSatiri> = (k, sutun) => ({
  baslik: kisaParca(adi(k), 'ad'), rozet: k.sinif === null ? null : sutun('sinif'), alt: [k.s.kod ? kisaParca(k.s.kod, 'ad') : null, k.s.kategori ? kisaParca(k.s.kategori, 'ad') : null],
  satirlar: [[k.s.kaliteSkor == null ? null : kisaParca(`Kalite ${String(k.s.kaliteSkor)}`, 'kalite'), k.s.teslimatSkor == null ? null : kisaParca(`Teslimat ${String(k.s.teslimatSkor)}`, 'teslimat'), k.uygunsuzluk > 0 ? kisaParca(`${String(k.uygunsuzluk)} uygunsuzluk`, 'uygunsuzluk') : null]],
  not: k.risk.length > 0 ? kisaParca(<span className="tc-km4-risk">{k.risk.join('; ')}</span>, 'risk') : null,
});

export function TedarikciKarnesi({ veri, yetki, gecis, gecisTamam }: EkranOzellikleri) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const menu = useKmMenusu();
  const [ara, araYaz] = useAdresAramasi();
  const [acik, acikYaz] = useState<string | null>(null);
  // Düzenlenen kaydın kimliği ya da YENI_KAYIT.
  const [form, formYaz] = useState<string | null>(null);
  const [silinecek, silinecekYaz] = useState<Tedarikci | null>(null);
  const yazabilir = yetki.kaynak('sup');
  useEffect(() => {
    if (!gecis?.ac) return;
    gecisTamam();
    if (gecis.ac === YENI_KAYIT) { if (yazabilir) formYaz(YENI_KAYIT); return; }
    formYaz(null);
    if (veri.sup.some((s) => s._id === gecis.ac)) acikYaz(gecis.ac); else bildir('bilgi', 'Bu kayıt artık yok.');
  // Geçiş bir kez işlenir.
  }, [gecis]);

  // 4513 D6: onay durumu Satın alma'daki değerlendirmeden, firma bağıyla gelir; bağsız kayıtta ya da görme yetkisi yokken boştur.
  const td = useQuery({
    queryKey: ['kalite-merkezi', 'tedarikci-degerlendirmeleri'],
    queryFn: () => api.get<TdListeCevabi>('/kalite-merkezi/tedarikci-degerlendirmeleri'),
    retry: false,
  });
  const satirlar = useMemo(() => {
    const durumlar = new Map((td.data?.firmalar ?? []).map((f) => [f.id, f.durum]));
    const ppm = tedarikciPpm(veri, 90).by;
    return veri.sup.map((s): KarneSatiri => {
      const p = ppm[s._id];
      return {
        s, sinif: s.kaliteSkor == null && s.teslimatSkor == null ? null : tedarikciNotu(s).metin, ppm: p !== undefined && p.r > 0 ? Math.round((p.b / p.r) * 1e6) : null,
        uygunsuzluk: tedarikciNcr(s, veri.ncr), risk: tedarikciRiski(s, veri.ncr), durum: typeof s.firmaId === 'number' ? durumlar.get(s.firmaId) ?? null : null,
      };
    }).sort((a, b) => b.risk.length - a.risk.length || adi(a).localeCompare(adi(b), 'tr'));
  }, [veri, td.data]);
  const aranan = sadelestir(ara);
  const uygun = useMemo(() => {
    const p = aranan.split(' ').filter(Boolean);
    return satirlar.filter((k) => { const m = sadelestir([k.s.kod, k.s.ad, k.s.kategori, sertifikalar(k)].filter(Boolean).join(' ')); return p.every((x) => m.includes(x)); });
  }, [satirlar, aranan]);
  const l = useIzgaraListesi({ anahtar: 'kalite-tedarikci-karnesi', sutunlar: SUTUNLAR, satirlar: uygun, degerListesi: true });

  const sil = async (s: Tedarikci) => {
    try {
      await komut.sil('sup', s);
      acikYaz(null);
      bildir('tamam', 'Kayıt silindi');
    } catch (e) {
      bildir('hata', hataIletisi(e, 'Kayıt silinemedi.'));
    }
  };
  const k = acik === null ? undefined : satirlar.find((x) => x.s._id === acik);
  const duzenlenen = form === null || form === YENI_KAYIT ? null : veri.sup.find((s) => s._id === form) ?? null;
  return (
    <Kart baslik="Tedarikçi karnesi" sag={yazabilir ? <Dugme simge="plus" onClick={() => { formYaz(YENI_KAYIT); }}>Tedarikçi ekle</Dugme> : undefined}>
      <Tablo<KarneSatiri>
        etiket="Tedarikçi karnesi" kip="kayit" kisa={kisa} sutunlar={SUTUNLAR} satirlar={l.satirlar} satirAnahtari={(x) => x.s._id} satirSec={(x) => { acikYaz(x.s._id); }} siralama={l.siralama} siralamaDegistir={l.siralamaDegistir} izgara={l.izgara}
        arac={{ arama: { deger: ara, degistir: araYaz, etiket: 'Tedarikçilerde ara', yerTutucu: 'Tedarikçi, kategori ya da sertifika' }, gorunum: l.gorunum, csv: { ad: 'tedarikci-karnesi' }, secenekler: menu }}
        bosMesaj={satirlar.length === 0 ? 'Henüz tedarikçi yok.' : aranan ? `“${ara.trim()}” için tedarikçi yok.` : 'Bu süzgeçte tedarikçi yok.'}
        bosEylem={l.suzuluyor && <Dugme simge="x" onClick={l.suzgeciTemizle}>Süzgeci temizle</Dugme>}
      />
      {k && form === null && (
        <Pencere acik tur="yan" baslik={adi(k)} altBaslik={[k.s.kod, k.s.kategori].filter(Boolean).join(' · ')} yaziSorusu={false} kapat={() => { acikYaz(null); }}
          alt={<>
            {yetki.silebilir('sup') && <Dugme simge="trash" onClick={() => { silinecekYaz(k.s); }}>Sil</Dugme>}
            {yazabilir && <Dugme tur="birincil" simge="edit" onClick={() => { formYaz(k.s._id); }}>Düzenle</Dugme>}
            <Dugme onClick={() => { acikYaz(null); }}>Kapat</Dugme>
          </>}>
          <div className="tc-km-u-kart">
            {k.risk.length > 0 && <p className="tc-km4-risk">{k.risk.join('; ')}</p>}
            <div className="tc-km4-karne">
              <BilgiListesi satirlar={[
                ['Sınıf', k.sinif && <Rozet ton={SINIF_TONU[k.sinif]}>{k.sinif}</Rozet>], ['Kalite', k.s.kaliteSkor], ['Teslimat', k.s.teslimatSkor],
                ['PPM (90 gün)', k.ppm === null ? null : sayiMetni(k.ppm)], ['Uygunsuzluk (12 ay)', k.uygunsuzluk],
              ]} />
              <BilgiListesi satirlar={[
                ['Değerlendirme', k.durum && <Rozet ton={durumTonu(k.durum)}>{TD_DURUM_ADLARI[k.durum]}</Rozet>], ['Kritiklik', k.s.kritik || null], ['Sertifikalar', sertifikalar(k) || null],
                ['Sertifika bitişi', k.s.sertBitis ? <Bitis s={k.s} /> : null], ['Son denetim', k.s.sonDenetim ? trd(k.s.sonDenetim) : null],
              ]} />
            </div>
          </div>
        </Pencere>
      )}
      {form !== null && (form === YENI_KAYIT || duzenlenen !== null) && <TedarikciFormu key={form} veri={veri} yetki={yetki} kayit={duzenlenen} kapat={() => { formYaz(null); }} />}
      <OnayPenceresi acik={silinecek !== null} baslik="Kaydı sil" tehlikeli onayMetni="Sil"
        onayla={() => { const s = silinecek; silinecekYaz(null); if (s) void sil(s); }} vazgec={() => { silinecekYaz(null); }}>
        <b>{silinecek?.ad}</b> kalıcı olarak silinecek. Bağlı kayıtlardaki referanslar boş kalır.
      </OnayPenceresi>
    </Kart>
  );
}
