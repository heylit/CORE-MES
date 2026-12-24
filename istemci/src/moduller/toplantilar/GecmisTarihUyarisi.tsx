import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import './toplantilar.css';

// Sonradan tutanak girmek için geçmiş tarih gerekir; yanlış yazılan yıl fark edilsin diye yalnız uyarılır (TOP-31).
export function GecmisTarihUyarisi({ tarih }: { tarih: string }) {
  if (tarih === '' || tarih >= tesisGunu(Date.now())) return null;
  return <p className="tc-form-tam tc-top-uyari" role="status">Tarih geçmişte. Yılı ve günü denetleyin; doğruysa kaydedebilirsiniz.</p>;
}
