import { OzetSeridi, SayiKarti, Simge } from '../../ortak/arayuz/index.ts';
import { saatMetni, yuzdeMetni } from './tesis.ts';
import type { IstasyonSatiri } from './tesisSatirlari.ts';
import type { TesisVerisi } from './tesisVerisi.ts';

export function TesisOzeti({ v }: { v: TesisVerisi }) {
  const makineler = v.makineler.filter((m) => m.aktif);
  const durumlar = new Map((v.durumlar ?? []).map((d) => [d.makineId, d.durum]));
  const say = (d: 'calisir' | 'ariza' | 'bakim' | undefined) => makineler.filter((m) => durumlar.get(m.id) === d).length;
  const atamaVar = v.istasyonKisileri != null && v.makineKisileri != null && v.ekipUyeleri != null;
  const atanan = new Set([...(v.istasyonKisileri ?? []), ...(v.makineKisileri ?? []), ...(v.ekipUyeleri ?? [])].filter((a) => !a.baslayacak).map((a) => a.kisiId)).size;
  const hafta = v.takvim ? v.takvim.isMerkezleri.filter((m) => m.aktif).reduce((t, m) => t + m.haftalikDakika, 0) : null;
  return (
    <OzetSeridi ince>
      <SayiKarti baslik="İş merkezi" simge="layers" sayi={v.merkezler.filter((m) => m.aktif).length} altMetin={`${String(v.istasyonlar.filter((i) => i.aktif).length)} istasyon`} />
      <SayiKarti baslik="Makine" simge="cpu" sayi={makineler.length} hata={v.durumlar === null}
        altMetin={`Elle girilen durum: ${String(say('calisir'))} çalışır, ${String(say('ariza'))} arızada, ${String(say('bakim'))} bakımda, ${String(say(undefined))} girilmemiş`} />
      <SayiKarti baslik="Atanmış kişi" simge="user" sayi={atamaVar ? atanan : null} />
      <SayiKarti baslik="Haftalık vardiya" simge="clock" hata={v.takvim === null} {...(hafta === null ? {} : { metin: `${saatMetni(hafta)} sa` })} altMetin="aktif iş merkezlerinin toplamı" />
    </OzetSeridi>
  );
}

// Açılan istasyonun kişileri ve ekipleri; makineleri tablonun alt satırlarıdır.
export function IstasyonKadrosu({ r }: { r: IstasyonSatiri }) {
  const kisiler = r.kisiler ?? [];
  const ekipler = r.ekipler ?? [];
  if (kisiler.length + ekipler.length === 0) return null;
  return (
    <dl className="tc-ist-kadro">
      {kisiler.length > 0 && (
        <div><dt>Kişiler</dt><dd>{kisiler.map((k, i) => (
          <span key={i} className="tc-ist-cip"><Simge ad="user" boyut="k" /> {k.ad} {yuzdeMetni(k.yuzde)}{k.makine && ` (${k.makine})`}{k.baslayacak && ' (başlayacak)'}</span>
        ))}</dd></div>
      )}
      {ekipler.length > 0 && <div><dt>Ekipler</dt><dd>{ekipler.map((e, i) => <span key={i} className="tc-ist-cip tc-ist-cip-ekip"><Simge ad="users" boyut="k" /> {e.ad}, {e.uye} üye</span>)}</dd></div>}
    </dl>
  );
}

export function TesisAciklamalari({ yazabilir }: { yazabilir: boolean }) {
  return (
    <>
      <p className="tc-ist-ipucu">Arızalı ya da bakımdaki makine plana iş almaz; durumu girilmemiş makine için plan çalışır varsayar.</p>
      <details className="tc-ist-plan-notu">
        <summary>Planlayıcı bir operasyonu nasıl yerleştirir</summary>
        <ol>
          <li>Rota adımında seçilen istasyonun (ve varsa alternatif istasyonların) aktif makinelerine bakar.</li>
          <li>Her makinede önceki işten sonraki ilk boş anı bulur. Bu an, iş merkezinin vardiya saatleri içindedir; molalar ve tatiller düşülür.</li>
          <li>Personel kısıtı açıksa o gün vardiyada olan personelin saati de yetmelidir.</li>
          <li>İşi en erken bitirecek makineyi seçer. Partiyi kendiliğinden bölmez; bölme elle yapılır.</li>
          <li>Süre = hazırlık + (işlem + değişim) × miktar ÷ istasyonun verimi. Kabul edilen ölçüm teorik süreye yazılır, plan teorik süreyi kullanır.</li>
        </ol>
      </details>
      <details className="tc-ist-nasil">
        <summary><Simge ad="help" boyut="k" /> Nasıl çalışır</summary>
        <p className="tc-ist-ipucu">
          {yazabilir ? '"Düzenle" hücreleri açar; değer alandan çıkınca kaydedilir, Escape vazgeçer, "Bitti" kapatır. ' : ''}
          İş merkezi bir bölüm ya da hattır, vardiya düzeni onda tutulur. İstasyon operasyonun yapıldığı yerdir; rota adımında seçilen odur.
          Makine istasyonun altındadır, satırın okuyla açılır. Operatör ihtiyacı bir makine çalışırken başında duran kişi sayısıdır (yarım için 0,5).
        </p>
      </details>
    </>
  );
}
