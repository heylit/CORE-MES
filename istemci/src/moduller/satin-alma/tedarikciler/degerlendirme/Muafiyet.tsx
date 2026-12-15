import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { TD_MUAFIYET_ADLARI, TD_MUAFIYET_TURLERI, type TdMuafiyetTuru } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdAyrintiCevabi, TdBelgeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { CokSatir, Girdi, Secim } from '../../../../ortak/arayuz/Alan.tsx';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { Pencere } from '../../../../ortak/arayuz/Pencere.tsx';
import { Tablo } from '../../../../ortak/arayuz/Tablo.tsx';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { dosyaYukle } from '../../../../ortak/veri/dosya-aktarimi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { tarihMetni } from './ortak.tsx';

type Elle = 'askiya-al' | 'listeden-cikar' | 'yeniden-ac';
const ELLE_BASLIK: Readonly<Record<Elle, string>> = { 'askiya-al': 'Askıya al', 'listeden-cikar': 'Listeden çıkar', 'yeniden-ac': 'Yeniden aç' };
const ELLE_SONUC: Readonly<Record<Elle, string>> = {
  'askiya-al': 'Tedarikçi askıya alındı', 'listeden-cikar': 'Tedarikçi listeden çıkarıldı', 'yeniden-ac': 'Tedarikçi yeniden açıldı (Aday)',
};
const ELLE_SIMGE = { 'askiya-al': 'pause', 'listeden-cikar': 'x', 'yeniden-ac': 'rotate' } as const;
const ASAMA_ADI = { oneri: 'Karar bekliyor', onaylandi: 'Onaylandı', reddedildi: 'Reddedildi' } as const;
const DORT_GOZ = 'Muafiyeti öneren karar veremez.';
const firmaYolu = (firmaId: number, eylem: string) => `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firmaId)}/${eylem}`;

// 4513 D4: muafiyet önerisi (satın alma; kanıt dosyası, EYDEP'te geçerlilik bitişi) ve elle durum (Kalite askıya alır, listeden çıkarır;
// yönetici yeniden açar). Hepsi gerekçeli; sunucu yetkiyi, dört gözü ve geçişi ayrıca denetler.
export function DurumEylemleri({ a, yenile }: { a: TdAyrintiCevabi; yenile: () => void }) {
  const { bildir } = useBildirim();
  const { data: kullanici } = useOturum();
  const islem = (ad: 'degerlendir' | 'onayla' | 'yeniden-ac') => kullanici?.islemler.includes(`kalite-merkezi.tedarikci-${ad}`) ?? false;
  const [elle, elleYaz] = useState<Elle | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const [muafAcik, muafAcikYaz] = useState(false);
  const [tur, turYaz] = useState<TdMuafiyetTuru>('kurum');
  const [bitis, bitisYaz] = useState('');
  const [kanit, kanitYaz] = useState<TdBelgeCevabi | null>(null);
  const [yukleniyor, yukleniyorYaz] = useState(false);
  const cikarildi = a.durum === 'listeden_cikarildi';
  const acikOneri = a.muafiyetler.some((m) => m.asama === 'oneri');
  const elleYap = useMutation({
    mutationFn: (e: Elle) => api.post(firmaYolu(a.firma.id, e), { surum: a.durumSurumu, gerekce: gerekce.trim() }),
    onSuccess: (_s, e) => { bildir('tamam', ELLE_SONUC[e]); elleYaz(null); gerekceYaz(''); yenile(); },
    onError: (h) => { yenile(); bildir('hata', hataIletisi(h, 'Durum değiştirilemedi.')); },
  });
  const oner = useMutation({
    mutationFn: () => api.post(firmaYolu(a.firma.id, 'muafiyet'), { tur, kanitOzeti: kanit!.ozet, bitis: tur === 'eydep' ? bitis : null }),
    onSuccess: () => { bildir('tamam', 'Muafiyet önerildi; Kalite kararı bekleniyor'); muafAcikYaz(false); kanitYaz(null); bitisYaz(''); yenile(); },
    onError: (h) => { yenile(); bildir('hata', hataIletisi(h, 'Muafiyet önerilemedi.')); },
  });
  const kanitYukle = async (dosya: File) => {
    yukleniyorYaz(true);
    try {
      const ozet = await dosyaYukle(new Uint8Array(await dosya.arrayBuffer()), () => undefined);
      kanitYaz(await api.post<TdBelgeCevabi>(firmaYolu(a.firma.id, 'muafiyet-belgeleri'), { ozet, ad: dosya.name }));
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Kanıt yüklenemedi.'));
    } finally {
      yukleniyorYaz(false);
    }
  };
  const elleGoster = (e: Elle): boolean => {
    if (e === 'yeniden-ac') return islem('yeniden-ac') && cikarildi;
    if (!islem('onayla') || cikarildi) return false;
    return e === 'listeden-cikar' || a.durum !== 'askida';
  };
  return (
    <>
      {islem('degerlendir') && !cikarildi && (
        <Dugme tur="ikincil" simge="clipboard-check" disabled={acikOneri} title={acikOneri ? 'Karar bekleyen öneri var' : undefined}
          onClick={() => { muafAcikYaz(true); }}>Muafiyet öner</Dugme>
      )}
      {(['askiya-al', 'listeden-cikar', 'yeniden-ac'] as const).filter(elleGoster).map((e) => (
        <Dugme key={e} tur={e === 'yeniden-ac' ? 'birincil' : 'ikincil'} simge={ELLE_SIMGE[e]} onClick={() => { elleYaz(e); }}>
          {ELLE_BASLIK[e]}
        </Dugme>
      ))}
      <Pencere acik={elle !== null} kapat={() => { elleYaz(null); }} baslik={elle === null ? '' : ELLE_BASLIK[elle]}
        alt={(
          <>
            <Dugme tur="ikincil" onClick={() => { elleYaz(null); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" disabled={gerekce.trim() === ''} yukleniyor={elleYap.isPending} onClick={() => { if (elle !== null) elleYap.mutate(elle); }}>
              {elle === null ? '' : ELLE_BASLIK[elle]}
            </Dugme>
          </>
        )}>
        {elle === 'yeniden-ac' && <p className="td-not">Firma Aday olur ve yeni ilk değerlendirme açılır.</p>}
        <CokSatir etiket="Gerekçe" required maxLength={1000} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} />
      </Pencere>
      <Pencere acik={muafAcik} kapat={() => { muafAcikYaz(false); }} baslik="Muafiyet öner"
        alt={(
          <>
            <Dugme tur="ikincil" onClick={() => { muafAcikYaz(false); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="clipboard-check" disabled={kanit === null || (tur === 'eydep' && bitis === '')} yukleniyor={oner.isPending}
              onClick={() => oner.mutate()}>Öner</Dugme>
          </>
        )}>
        <Secim etiket="Muafiyet türü" value={tur} onChange={(o) => { turYaz(o.target.value as TdMuafiyetTuru); }}
          secenekler={TD_MUAFIYET_TURLERI.map((t) => ({ deger: t, baslik: TD_MUAFIYET_ADLARI[t] }))} />
        <label className="td-dosya">
          <span>{kanit?.ad ?? 'Kanıt dosyası seçilmedi'}</span>
          <input type="file" accept="application/pdf,image/png,image/jpeg" aria-label="Kanıt dosyası" disabled={yukleniyor}
            onChange={(o) => { const f = o.target.files?.[0]; if (f) void kanitYukle(f); }} />
        </label>
        {tur === 'eydep' && (
          <Girdi etiket="Geçerlilik bitişi" type="date" required value={bitis} onChange={(o) => { bitisYaz(o.target.value); }}
            ipucu="Sonraki değerlendirme bu tarihtir." />
        )}
        <p className="td-not">Kalite onaylarsa firma Onaylı olur.</p>
      </Pencere>
    </>
  );
}

export function MuafiyetTablosu({ a, yenile }: { a: TdAyrintiCevabi; yenile: () => void }) {
  const { bildir } = useBildirim();
  const { data: kullanici } = useOturum();
  const karar = kullanici?.islemler.includes('kalite-merkezi.tedarikci-onayla') ?? false;
  const ver = useMutation({
    mutationFn: (k: { id: number; surum: number; karar: 'onayla' | 'reddet' }) =>
      api.post(`/kalite-merkezi/tedarikci-degerlendirmeleri/muafiyetler/${String(k.id)}/karar`, { surum: k.surum, karar: k.karar }),
    onSuccess: (_s, k) => { bildir('tamam', k.karar === 'onayla' ? 'Muafiyet onaylandı' : 'Muafiyet reddedildi'); yenile(); },
    onError: (h) => { yenile(); bildir('hata', hataIletisi(h, 'Karar kaydedilemedi.')); },
  });
  return (
    <Tablo etiket="Muafiyetler" satirlar={a.muafiyetler} satirAnahtari={(m) => String(m.id)} bosMesaj="Muafiyet önerisi yok."
      sutunlar={[
        { anahtar: 'oneri', baslik: 'Öneri', kirilmaz: true, hucre: (m) => tarihMetni(m.oneri.slice(0, 10)) },
        { anahtar: 'tur', baslik: 'Tür', hucre: (m) => TD_MUAFIYET_ADLARI[m.tur] },
        {
          anahtar: 'kanit', baslik: 'Kanıt',
          hucre: (m) => <a href={`/api${firmaYolu(a.firma.id, 'muafiyet-belgeleri')}/${m.kanit.ozet}`}>{m.kanit.ad ?? 'Kanıt'}</a>,
        },
        { anahtar: 'bitis', baslik: 'Bitiş', kirilmaz: true, hucre: (m) => tarihMetni(m.bitis) },
        { anahtar: 'asama', baslik: 'Aşama', hucre: (m) => ASAMA_ADI[m.asama] },
        { anahtar: 'oneren', baslik: 'Öneren', hucre: (m) => m.oneren ?? '–' },
        { anahtar: 'karar', baslik: 'Karar veren', hucre: (m) => m.kararVeren ?? '–' },
        {
          anahtar: 'eylem', baslik: '',
          hucre: (m) => (karar && m.asama === 'oneri' ? (
            <span className="td-alt">
              <Dugme tur="birincil" simge="check" disabled={m.onerenMi} title={m.onerenMi ? DORT_GOZ : undefined} yukleniyor={ver.isPending}
                onClick={() => ver.mutate({ id: m.id, surum: m.surum, karar: 'onayla' })}>Onayla</Dugme>
              <Dugme tur="ikincil" disabled={m.onerenMi} title={m.onerenMi ? DORT_GOZ : undefined}
                onClick={() => ver.mutate({ id: m.id, surum: m.surum, karar: 'reddet' })}>Reddet</Dugme>
            </span>
          ) : null),
        },
      ]} />
  );
}
