import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ALARM_KAYNAKLARI, GECIS_ESIKLERI, type AlarmKaynagi, type GecisOlcutu } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import type { TezgahGecisCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { Dugme, Kart, OnayPenceresi, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { GOLGE_NOTU, Kirilmaz, makineMetni, SorguDurumu, useDeneme } from './deneme-ortak.tsx';
import './tezgah-baglantisi.css';

const yuzde = (n: number) => `%${String(n * 100).replace('.', ',')}`;
export const OLCUT_ADI: Record<GecisOlcutu, string> = {
  esleme: 'Makine eşlemesi onaylı',
  'veri-boslugu': `Veri boşluğu planlı sürenin ${yuzde(GECIS_ESIKLERI.veriBoslugu)}’sinin altında`,
  'sayac-farki': `Sayaç farkı kapanan işlerde ${yuzde(GECIS_ESIKLERI.sayacFarki)}’in altında (en az ${GECIS_ESIKLERI.enAzIs} iş)`,
  'program-eslesmesi': `Program eşleşmesi ${yuzde(GECIS_ESIKLERI.programEslesmesi)}’in üstünde`,
  'alarm-okunuyor': 'Alarm okunuyor',
  'saat-farki': `Kumanda saati farkı ${GECIS_ESIKLERI.saatFarkiSn} sn’nin altında`,
  'is-eslesmesi': `Üretim artışlarının ${yuzde(GECIS_ESIKLERI.isEslesmesi)}’inden fazlası bir iş emrine bağlı`,
  uyusmazlik: `“Uyuşmuyor” oranı ${yuzde(GECIS_ESIKLERI.uyusmazlik)}’nin altında`,
};

type Makine = TezgahGecisCevabi['makineler'][number];
type Olcut = Makine['olcutler'][number];

export const ALARM_KAYNAGI_SECENEGI: Record<AlarmKaynagi, string> = { smartes: 'SmartES’ten alınacak', terminal: 'Terminalden alınacak' };
const durumMetni = (o: Olcut): string => (o.tamam ? 'Tamam' : o.olculemez ? 'Ölçülemez' : 'Eksik');

// Kumandanın vermediği alarm (Heidenhain kod 22) bu kaynakta ölçülemez (4128): eksik sayılmaz; alarmın alınacağı kaynak seçilince hazırlığı
// düşürmez. Seçim yalnız bu ekranın eşleme kaydına yazılır, geçişi açmaz.
function AlarmKaynagiSecimi({ m }: { m: Makine }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const kaydet = useMutation({
    mutationFn: (alarmKaynagi: AlarmKaynagi | null) =>
      api.post(`/tezgah-baglantisi/deneme/esleme/${encodeURIComponent(m.cihazAdi)}/alarm-kaynagi`, { alarmKaynagi }),
    onSuccess: () => {
      void istemci.invalidateQueries({ queryKey: ['tezgah-baglantisi', 'deneme'] });
      bildir('tamam', `${m.cihazAdi} alarm kaynağı kaydedildi`);
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Alarm kaynağı kaydedilemedi')); },
  });
  return (
    <label className="tc-tzb-alt tc-tzb-secim-satir">
      <span>Alarm</span>
      <select className="tc-alan-kutu" aria-label={`${m.cihazAdi} alarm kaynağı`} value={m.alarmKaynagi ?? ''} disabled={kaydet.isPending}
        onChange={(o) => kaydet.mutate(o.target.value === '' ? null : (o.target.value as AlarmKaynagi))}>
        <option value="">Kaynak seçilmedi</option>
        {ALARM_KAYNAKLARI.map((k) => <option key={k} value={k}>{ALARM_KAYNAGI_SECENEGI[k]}</option>)}
      </select>
    </label>
  );
}

// 4400 (kart a): hazır makinede OEE çalışma süresi bu andan sonra tezgâhtan alınır; terminale dönüş aralığı bitirir. Geçmiş dönemler
// değişmez. Düğme yalnız ölçütleri tamam, eşli ve SmartES'ten okunmayan makinede; açık geçişte "Terminale dön" her zaman görünür.
function OeeGecisi({ m }: { m: Makine }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [onay, onayYaz] = useState(false);
  const acik = m.oeeGecisi;
  const ad = makineMetni(m.makine, m.cihazAdi);
  const degistir = useMutation({
    mutationFn: () => api.post(`/tezgah-baglantisi/deneme/gecis/${encodeURIComponent(m.cihazAdi)}/${acik === null ? 'oee-ac' : 'oee-kapat'}`, {}),
    onSuccess: () => {
      onayYaz(false);
      void istemci.invalidateQueries({ queryKey: ['tezgah-baglantisi', 'deneme'] });
      void istemci.invalidateQueries({ queryKey: ['oee'] });
      bildir('tamam', acik === null ? `${m.makine?.kod ?? m.cihazAdi} OEE'si artık tezgâhtan` : `${m.makine?.kod ?? m.cihazAdi} OEE'si terminale döndü`);
    },
    onError: (h) => { onayYaz(false); bildir('hata', hataIletisi(h, 'OEE kaynağı değiştirilemedi')); },
  });
  if (acik === null && !(m.hazir && !m.smartes && m.makine !== null)) return null;
  return (
    <div className="tc-tzb-oee-gecisi">
      {acik === null
        ? <Dugme tur="birincil" simge="gauge" onClick={() => onayYaz(true)}>OEE'yi tezgâhtan al</Dugme>
        : (
          <>
            <span className="tc-tzb-oee-gecisi-durum">
              <Rozet ton="tamam">OEE tezgâhtan</Rozet>
              <span className="tc-tzb-alt">{tarihSaatMetni(acik.baslangic)}{acik.acan !== null && ` · ${acik.acan}`}</span>
            </span>
            <Dugme simge="back" onClick={() => onayYaz(true)}>Terminale dön</Dugme>
          </>
        )}
      <OnayPenceresi acik={onay} yukleniyor={degistir.isPending} vazgec={() => onayYaz(false)} onayla={() => degistir.mutate()}
        baslik={acik === null ? `${ad}: OEE tezgâhtan alınsın mı?` : `${ad}: OEE terminale dönsün mü?`}
        onayMetni={acik === null ? 'Tezgâhtan al' : 'Terminale dön'}>
        {acik === null
          ? <p>Bu andan sonra makinenin kullanılabilirliği tezgâhın çalışma süresinden hesaplanır. Bağlantı kopukken süre terminalden alınır ve veri boşluğu ayrıca gösterilir. Geçmiş dönemler değişmez; istediğiniz an terminale dönebilirsiniz.</p>
          : <p>Bu andan sonra süre yine terminalden hesaplanır. Tezgâhtan alınan geçmiş dönemler olduğu gibi kalır.</p>}
      </OnayPenceresi>
    </div>
  );
}

function MakineHazirligi({ m }: { m: Makine }) {
  const eksik = m.olcutler.filter((o) => !o.tamam && !o.olculemez).length;
  const secimBekliyor = m.olcutler.some((o) => o.olculemez) && m.alarmKaynagi === null;
  return (
    <section className="tc-tzb-kart" aria-label={makineMetni(m.makine, m.cihazAdi)}>
      <span className="tc-tzb-kart-ust">
        <Kirilmaz>{makineMetni(m.makine, m.cihazAdi)}</Kirilmaz>
        {m.hazir ? <Rozet ton="tamam">Geçişe hazır</Rozet> : eksik > 0 ? <Rozet ton="pasif">{eksik} eksik</Rozet> : null}
        {!m.hazir && secimBekliyor && <Rozet ton="uyari">Alarm kaynağı seçilmeli</Rozet>}
      </span>
      <ul className="tc-tzb-olcutler">
        {m.olcutler.map((o) => (
          <li key={o.olcut} className={o.tamam ? undefined : o.olculemez ? 'tc-tzb-olculemez' : 'tc-tzb-eksik'}>
            <Simge ad={o.tamam ? 'check' : o.olculemez ? 'minus' : 'x'} boyut="k" />
            <span>{OLCUT_ADI[o.olcut]}</span>
            <span className="tc-tzb-alt">{durumMetni(o)} · {o.deger ?? 'değer yok'}{o.neden !== null && ` · ${o.neden}`}</span>
            {o.olculemez && o.olcut === 'alarm-okunuyor' && <AlarmKaynagiSecimi m={m} />}
          </li>
        ))}
      </ul>
      <OeeGecisi m={m} />
    </section>
  );
}

export function GecisHazirligi() {
  const sorgu = useDeneme<TezgahGecisCevabi>('gecis', 'yedi-gun');
  const v = sorgu.data;
  return (
    <Kart baslik="Geçiş hazırlığı">
      <div className="tc-tzb">
        <p className="tc-tzb-not">{GOLGE_NOTU}</p>
        <p className="tc-tzb-not">
          Son 7 gün, makine başına. Eşikler öneridir. Hazır makinede “OEE'yi tezgâhtan al” o makinenin OEE çalışma süresini bu andan sonra tezgâhtan alır; geçmiş dönemler değişmez.
          “Ölçülemez”: kaynak bu bilgiyi hiç vermiyor (ör. Heidenhain kumandası alarmı vermiyor); eksik sayılmaz, alarmın alınacağı kaynak seçilince hazırlığı düşürmez.
        </p>
        <SorguDurumu sorgu={sorgu} baslik="Geçiş hazırlığı" />
        {v && <div className="tc-tzb-kartlar-hep">{v.makineler.map((m) => <MakineHazirligi key={m.cihazAdi} m={m} />)}</div>}
      </div>
    </Kart>
  );
}
