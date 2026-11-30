import { describe, expect, it } from 'vitest';
import type { RfqAyrintisi, RfqDurumu } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { gecmisAsamaUyarisi, rfqDuzenlenir } from './rfq-gorunum.ts';

// 4001-8 a: istemcideki liste sunucudaki siparisler/kurallar.ts RFQ_DUZENLEME_DURUMLARI'nın kopyasıdır; tablo ikisini birlikte sabitler.
const DURUMLAR: RfqDurumu[] = ['taslak', 'degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'no-go', 'teklife-dondu', 'iptal'];
const BEKLENEN = {
  rfq: ['taslak', 'degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'no-go'],
  'on-teknik': ['degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'no-go'],
  'go-no-go': ['karar-bekliyor', 'go', 'no-go'],
} as const;
const ASAMA = { rfq: 'taslak', 'on-teknik': 'degerlendirmede', 'go-no-go': 'karar-bekliyor' } as const;
const rfq = (durum: RfqDurumu) => ({ durum }) as RfqAyrintisi;

describe('4001-8 a: RFQ aşama düzenleme tablosu', () => {
  for (const alan of ['rfq', 'on-teknik', 'go-no-go'] as const) {
    it(`${alan}: düzenlenir mi ve uyarı`, () => {
      for (const durum of DURUMLAR) {
        const duzenlenir = (BEKLENEN[alan] as readonly RfqDurumu[]).includes(durum);
        expect(rfqDuzenlenir(rfq(durum), alan), `${alan} ${durum}`).toBe(duzenlenir);
        const uyari = gecmisAsamaUyarisi(rfq(durum), alan);
        if (!duzenlenir || durum === ASAMA[alan]) expect(uyari, `${alan} ${durum} uyarı yok`).toBeNull();
        else expect(uyari, `${alan} ${durum} uyarı var`).toMatch(/^Bu aşama geçti; RFQ şu an "/);
      }
    });
  }
});
