import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DenetciKademeleriCevabi, DenetciKademesi, KademeYazGovdesi } from '#paylasilan/sozlesme/denetim-plani.ts';
import type { IcDenetimlerCevabi } from '#paylasilan/sozlesme/ic-denetimler.ts';
import { AcilirBolum, CokSatir, Dugme, DurumKutusu, FormPenceresi, Girdi, Kart, Rozet, Secim, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../../../ortak/veri/form.ts';
import { useKorumaliKomut } from '../../../../ortak/veri/korumali-komut.ts';
import { useDenetim } from '../baglam.tsx';
import { gunMetni, KADEMELER, kademeAdi } from './kurallar.ts';

// Denetçinin kademesi yalnız kayıttır (4881 D4): kimsenin seçilmesini engellemez, uyarı da çıkarmaz.
const KADEME_UCU = '/denetim-hazirlik/denetci-kademeleri';
const KADEME_ANAHTARI = ['denetim-hazirlik', 'denetci-kademeleri'] as const;

interface KademeFormu { kisiId: string; kademe: string; dayanak: string; gecerlilik: string }

function KademePenceresi({ veri, kisiId, kapat, kaydedildi }: { veri: DenetciKademeleriCevabi; kisiId: string; kapat: () => void; kaydedildi: (c: DenetciKademeleriCevabi) => void }) {
  const yaz = useKorumaliKomut<KademeYazGovdesi, DenetciKademeleriCevabi>({ gonder: (g, deneme) => api.post(KADEME_UCU, g, deneme) });
  const form = useForm<KademeFormu, DenetciKademeleriCevabi>({
    ilk: { kisiId, kademe: '', dayanak: '', gecerlilik: veri.bugun },
    dogrula: (x): AlanHatalari => ({
      ...(x.kisiId === '' ? { kisiId: 'Kişi seçin.' } : {}), ...(x.kademe === '' ? { kademe: 'Kademe seçin.' } : {}),
      ...(x.dayanak.trim() === '' ? { dayanak: 'Dayanağını yazın.' } : {}),
      ...(x.gecerlilik === '' ? { gecerlilik: 'Tarih girin.' } : x.gecerlilik > veri.bugun ? { gecerlilik: 'Tarih bugünden ileri olamaz.' } : {}),
    }),
    kaydet: (x) => yaz.mutateAsync({ kisiId: Number(x.kisiId), kademe: x.kademe as DenetciKademesi, dayanak: x.dayanak.trim(), gecerlilik: x.gecerlilik }),
    basarili: kaydedildi,
    hataIletisi: 'Kademe kaydedilemedi.',
  });
  return (
    <FormPenceresi acik kapat={kapat} baslik="Denetçi kademesi yaz" form={form}>
      <Secim etiket="Kişi" required bosSecenek="Seçiniz" {...form.alan('kisiId')} secenekler={veri.kisiler.map((k) => ({ deger: String(k.id), baslik: k.ad }))} />
      <Secim etiket="Kademe" required bosSecenek="Seçiniz" {...form.alan('kademe')} secenekler={KADEMELER.map((k) => ({ deger: k.anahtar, baslik: k.ad }))} />
      <CokSatir etiket="Dayanak" required maxLength={500} ipucu="Kurs belgesi, katıldığı denetimler ya da karar." {...form.alan('dayanak')} />
      <Girdi etiket="Geçerli olduğu tarih" type="date" required max={veri.bugun} {...form.alan('gecerlilik')} />
      <p>Kayıt sonradan değiştirilemez; yeni durum yeni satır olarak eklenir.</p>
    </FormPenceresi>
  );
}

export function Kademeler({ denetciler }: { denetciler: IcDenetimlerCevabi['denetciler'] }) {
  const { yetki } = useDenetim();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [pencere, pencereYaz] = useState<string | null>(null);
  const sorgu = useQuery({ queryKey: KADEME_ANAHTARI, queryFn: () => api.get<DenetciKademeleriCevabi>(KADEME_UCU) });
  if (sorgu.data === undefined) {
    return (
      <Kart baslik="Denetçiler">
        {sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Denetçi kademeleri alınamadı.')} yenile={() => { void sorgu.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />}
      </Kart>
    );
  }
  const veri = sorgu.data;
  const yazili = new Set(veri.kademeler.map((k) => k.kisi.id));
  const yazilmamis = denetciler.filter((k) => !yazili.has(k.id));
  const ekle = (kisiId: number) => yetki.denetimYazabilir && veri.kisiler.some((k) => k.id === kisiId) &&
    <Dugme simge="edit" aria-label={`${veri.kisiler.find((k) => k.id === kisiId)?.ad ?? ''}: kademe yaz`} onClick={() => { pencereYaz(String(kisiId)); }}>Kademe yaz</Dugme>;
  return (
    <Kart baslik="Denetçiler" sag={yetki.denetimYazabilir && <Dugme simge="plus" onClick={() => { pencereYaz(''); }}>Kişi ekle</Dugme>}>
      <ul className="tc-dhv-liste" aria-label="Denetçiler">
        {veri.kademeler.map(({ kisi, gecmis }) => (
          <li key={kisi.id} className="tc-dhv-kademe">
            <div className="tc-dhv-plan">
              <span className="tc-dhv-ad"><b>{kisi.ad} <Rozet ton={gecmis[0]?.kademe === 'yok' ? 'pasif' : 'bilgi'}>{kademeAdi(gecmis[0]?.kademe ?? null)}</Rozet></b></span>
              {ekle(kisi.id)}
            </div>
            <AcilirBolum baslik="Kademe geçmişi" sayi={gecmis.length}>
              <ul className="tc-dhv-liste" aria-label={`${kisi.ad} kademe geçmişi`}>
                {gecmis.map((g) => <li key={g.id}><span className="tc-dhv-ad"><b>{`${kademeAdi(g.kademe)}, ${gunMetni(g.gecerlilik)}`}</b><small>{`${g.dayanak} · Yazan: ${g.yazan.ad}, ${gunMetni(g.zaman)}`}</small></span></li>)}
              </ul>
            </AcilirBolum>
          </li>
        ))}
        {yazilmamis.map((k) => (
          <li key={k.id} className="tc-dhv-plan"><span className="tc-dhv-ad"><b>{k.ad}</b><small>Kademe yazılmamış</small></span>{ekle(k.id)}</li>
        ))}
      </ul>
      {pencere !== null && (
        <KademePenceresi
          veri={veri} kisiId={pencere} kapat={() => { pencereYaz(null); }}
          kaydedildi={(c) => {
            istemci.setQueryData(KADEME_ANAHTARI, c); void istemci.invalidateQueries({ queryKey: ['denetim-hazirlik', 'ic-denetimler'], exact: true });
            pencereYaz(null); bildir('tamam', 'Kademe kaydedildi');
          }}
        />
      )}
    </Kart>
  );
}
