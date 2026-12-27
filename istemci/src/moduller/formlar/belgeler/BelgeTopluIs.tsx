import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { YonetimBelgesiAyrintisi, YonetimBelgesiSatiri, YonetimKitlesi } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { Bant, Dugme, Girdi, Ilerleme, Pencere, Rozet, Tablo, useTelefon, type Sutun } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi, api } from '../../../ortak/veri/api.ts';
import { AdHucresi } from '../AdHucresi.tsx';
import { anahtarlar } from '../anahtarlar.ts';
import { tarihMetni } from '../gorunum.ts';
import { useSiraliIs, type IsSonucu } from '../sirali-is.ts';
import { belgeYolu, komutHatasi } from './BelgePencereleri.tsx';
import { BOS_KITLE, KimGorurAlani, kitleAdi, tamKitle, type KitleTaslagi } from './KimGorur.tsx';

export type TopluKip = 'gonder' | 'yayimla' | 'kim-gorur';
const YAZI = {
  gonder: { baslik: 'Belgeleri onaya gönder', yol: 'onaya-gonder', dugme: 'belgeyi onaya gönder', olacak: 'Gönderilecek', oldu: 'Gönderildi', olmadi: 'Gönderilmedi' },
  yayimla: { baslik: 'Belgeleri yayımla', yol: 'yayimla', dugme: 'belgeyi yayımla', olacak: 'Yayımlanacak', oldu: 'Yayımlandı', olmadi: 'Yayımlanmadı' },
  'kim-gorur': { baslik: 'Belgeleri kim görür', yol: 'kim-gorur', dugme: 'belgede değiştir', olacak: 'Değişecek', oldu: 'Değişti', olmadi: 'Değişmedi' },
} as const;

const ACIKLAMA: Record<TopluKip, string> = {
  gonder: 'Belgeler Genel Müdür Yardımcısı\'nın onay listesine düşer; yayımlanana kadar değiştirilemez.',
  yayimla: 'Yayımlanan sürüm yürürlüğe girer, önceki sürüm geçersiz olur.',
  'kim-gorur': 'Yalnız kimin göreceği değişir ve eski sürümlerde de geçerlidir. Yayımlanmış belgeyi daha çok role yalnız yönetici açar.',
};

// Belgeyi dışarıda bırakan neden; yoksa null.
export function topluEngeli(kip: TopluKip, b: YonetimBelgesiSatiri, kitle: YonetimKitlesi | null = null): string | null {
  if (kip === 'kim-gorur') {
    if (b.durum === 'kaldirildi') return 'Yürürlükten kaldırılmış.';
    if (b.acik?.durum === 'onay-bekliyor') return 'Taslağı onay bekliyor; önce geri çekin.';
    return kitle?.kisitli === false && !b.kisitli ? 'Zaten bütün roller görüyor.' : null;
  }
  if (b.acik === null) return 'Açık taslak yok.';
  if (kip === 'yayimla') return b.acik.durum === 'onay-bekliyor' ? null : 'Onaya gönderilmemiş.';
  return b.acik.durum === 'onay-bekliyor' ? 'Zaten onayda.' : b.acik.eksik;
}

const surumMetni = ({ acik }: YonetimBelgesiSatiri): string | null => (acik === null ? null : `Rev ${acik.revNo ?? '—'} · ${tarihMetni(acik.revTarihi)}`);

interface Satir { b: YonetimBelgesiSatiri; engel: string | null; sonuc: IsSonucu | null }

// Her belge listede görülen sürümüyle ayrı gider: bu arada değişen kalır, ötekiler geçer.
export function BelgeTopluIs({ kip, secilen, kapat }: { kip: TopluKip; secilen: readonly YonetimBelgesiSatiri[]; kapat: () => void }) {
  const istemci = useQueryClient();
  const telefon = useTelefon();
  const y = YAZI[kip];
  const [tarih, tarihYaz] = useState('');
  const [kitleTaslagi, kitleTaslagiYaz] = useState<KitleTaslagi>(BOS_KITLE);
  const kitle = tamKitle(kitleTaslagi);
  const [sonuclar, sonuclarYaz] = useState<ReadonlyMap<number, IsSonucu>>(new Map());
  const satirlar = secilen.map((b): Satir => ({ b, engel: topluEngeli(kip, b, kitle), sonuc: sonuclar.get(b.id) ?? null }));
  const { durum, baslat, durdur } = useSiraliIs<Satir>(async ({ b }) => {
    await api.post<YonetimBelgesiAyrintisi>(`${belgeYolu(b.id)}/${y.yol}`, kip === 'kim-gorur' ? { ...kitle, surum: b.surum }
      : { surumId: b.acik?.surumId, surum: b.surum, ...(kip === 'yayimla' ? { gozdenGecirme: tarih === '' ? null : tarih } : {}) });
    return { tur: 'tamam', not: null };
  }, (h) => (h instanceof ApiHatasi && h.durum === 409 && h.sunucuIletisi === null ? 'Bu arada değişti; sayfayı yenileyip bakın.' : komutHatasi(h, 'İşlem yapılamadı.')));
  const bekleyen = satirlar.filter((x) => x.engel === null && x.sonuc === null);
  const calis = async () => {
    const r = await baslat(bekleyen);
    sonuclarYaz((e) => new Map([...e, ...[...r].map(([x, s]) => [x.b.id, s] as const)]));
    void istemci.invalidateQueries({ queryKey: anahtarlar.belgeler });
  };
  const olan = [...sonuclar.values()].filter((x) => x.tur === 'tamam').length;
  const sira = (x: Satir) => (x.sonuc?.tur === 'tamam' ? 2 : x.sonuc === null && x.engel === null ? 1 : 0);
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'no', baslik: 'No', hucre: (x) => x.b.numara, mono: true, kirilmaz: true, kartta: false },
    { anahtar: 'ad', baslik: 'Ad', kartTamSatir: true, hucre: (x) => <AdHucresi ad={x.b.ad} alt={[telefon ? x.b.numara : null, surumMetni(x.b), x.sonuc?.not ?? (x.sonuc === null ? x.engel : null)]} /> },
    { anahtar: 'gorur', baslik: 'Kim görür', kartta: true, hucre: (x) => kitleAdi(kip === 'kim-gorur' && x.sonuc?.tur === 'tamam' && kitle !== null ? kitle.kisitli : x.b.kisitli) },
    { anahtar: 'durum', baslik: 'Durum', kartRozet: true, hucre: (x) => (x.sonuc !== null
      ? <Rozet ton={x.sonuc.tur === 'tamam' ? 'tamam' : 'hata'}>{x.sonuc.tur === 'tamam' ? y.oldu : y.olmadi}</Rozet>
      : <Rozet ton={x.engel === null ? 'bilgi' : 'pasif'}>{x.engel === null ? y.olacak : 'Kalır'}</Rozet>) },
  ];
  return (
    <Pencere acik kapat={() => { durdur(); kapat(); }} tur="yan" baslik={y.baslik}
      alt={durum.calisiyor ? <Dugme onClick={durdur}>Durdur</Dugme> : bekleyen.length === 0
        ? <Dugme tur="birincil" onClick={kapat}>Kapat</Dugme>
        : <Dugme tur="birincil" simge="check" disabled={kip === 'kim-gorur' && kitle === null} onClick={() => { void calis(); }}>{`${String(bekleyen.length)} ${y.dugme}`}</Dugme>}>
      <div className="tc-frm-yigin">
        <p>{ACIKLAMA[kip]}</p>
        {kip === 'kim-gorur' && !durum.calisiyor && sonuclar.size === 0 && secilen.length > 0 && <KimGorurAlani kitle={kitleTaslagi} yaz={kitleTaslagiYaz} />}
        {kip === 'yayimla' && !durum.calisiyor && bekleyen.length > 0 && <Girdi etiket="Sonraki gözden geçirme" type="date" value={tarih} onChange={(e) => tarihYaz(e.target.value)} ipucu="Hepsine yazılır; boş bırakılabilir." />}
        {durum.calisiyor && (
          <div role="status" className="tc-frm-yigin">
            <span>{`${String(durum.biten)} / ${String(durum.toplam)} belge işlendi`}</span>
            <Ilerleme deger={durum.biten} en={durum.toplam} etiket="İşlenen belge" />
          </div>
        )}
        {!durum.calisiyor && sonuclar.size > 0 && <p role="status">{`${y.oldu}: ${String(olan)}${sonuclar.size > olan ? ` · ${y.olmadi}: ${String(sonuclar.size - olan)}` : ''}`}</p>}
        {!durum.calisiyor && durum.kesildi && <Bant ton="uyari">{`Bağlantı ya da oturum kesildi; ${String(bekleyen.length)} belge kaldı.`}</Bant>}
        {secilen.length === 0 ? <Bant ton="uyari" rol="note">Seçilenlerde belge yok. Form ve mevzuat bu işleme girmez.</Bant> : <Tablo<Satir> etiket="Seçilen belgeler" satirlar={satirlar.toSorted((a, b) => sira(a) - sira(b))} satirAnahtari={(x) => x.b.id} sutunlar={sutunlar} kip="kayit" />}
      </div>
    </Pencere>
  );
}
