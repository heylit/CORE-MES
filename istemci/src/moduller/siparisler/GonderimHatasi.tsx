import type { FormDurumu } from '../../ortak/veri/form.ts';
import { ESKI_SURUM_ILETISI } from './yazma.ts';

// Gönderim düğmesinin hemen üstünde: uzun formda alan hatası ekranın dışında kalabilir, ya da sunucunun bağladığı alan o kipte çizilmiyor
// olabilir (planlı sürümde termin tarihi). İletiler burada da yazılır; ilk hatalı alana ayrıca gidilir (useHataOdagi).
// Yapışkan çubuklu formda liste çubuğun üstünde, akıştadır (`cubuklu`): çubukta dursa doldurulacak alanı örter; çubukta CubukHatasi yalnız sayıyı yazar.
// etiket: alan yolundan kalemin adı (aynı ileti birden çok kalemde çıkınca hangisi olduğu okunur); null ise ileti yalın yazılır.
export function GonderimHatasi<D extends object>({ form, etiket, cubuklu = false }: { form: FormDurumu<D>; etiket?: (yol: string) => string | null; cubuklu?: boolean }) {
  const iletiler = [...new Set(Object.entries(form.hatalar).map(([yol, ileti]) => {
    const ad = etiket?.(yol) ?? null;
    return ad === null ? ileti : `${ad}: ${ileti}`;
  }))];
  const genel = cubuklu ? null : form.genelHata;
  if (genel === null && iletiler.length === 0) return null;
  return (
    <div className="tc-sp-hata" role="alert">
      {genel !== null && <p>{form.eskiSurum ? ESKI_SURUM_ILETISI : genel}</p>}
      {iletiler.length > 0 && (
        <>
          {!cubuklu && <p>{`Kaydedilmedi: ${String(Object.keys(form.hatalar).length)} alanda eksik ya da hatalı değer var.`}</p>}
          <ul>{iletiler.map((i) => <li key={i}>{i}</li>)}</ul>
        </>
      )}
    </div>
  );
}

// Alana bağlı olmayan ret (yetki, eski sürüm) uzun formda çubukta görünür; alan hataları için sayı yazar, alan kendi iletisini taşır.
export function CubukHatasi<D extends object>({ form }: { form: FormDurumu<D> }) {
  const sayi = Object.keys(form.hatalar).length;
  if (form.genelHata !== null) return <p className="tc-sp-hata" role="alert">{form.eskiSurum ? ESKI_SURUM_ILETISI : form.genelHata}</p>;
  return sayi === 0 ? null : <p className="tc-sp-hata">{`${String(sayi)} alanda eksik`}</p>;
}
