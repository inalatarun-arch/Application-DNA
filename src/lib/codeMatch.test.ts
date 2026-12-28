import { describe, expect, it } from 'vitest';
import { suggestFiles } from '@/lib/codeMatch';
import type { TechnicalComponent } from '@/db/types';

const c = (id: string, name: string) => ({ id, name }) as TechnicalComponent;
const paths = ['src/invoice/InvoiceService.java', 'src/invoice/InvoiceServiceTest.java', 'src/tests/invoice_service.test.ts', 'db/tables/ap_invoices.sql', 'node_modules/x/InvoiceService.js', 'docs/invoice-service.md', 'src/login.ts'];

describe('suggestFiles', () => {
  it('matches across naming styles and prefers source over tests and vendored copies', () => {
    const out = suggestFiles([c('1', 'Invoice Service'), c('2', 'AP_INVOICES'), c('3', 'Ledger posting')], paths);
    expect(out.map((s) => [s.componentId, s.path])).toEqual([['1', 'src/invoice/InvoiceService.java'], ['2', 'db/tables/ap_invoices.sql']]);
  });
  it('does not take a sibling for the component itself', () => {
    const out = suggestFiles([c('1', 'SUP_PKG.UPDATE_SUPPLIER'), c('2', 'SUP_PKG.SUSPEND_SUPPLIER')], ['db/sup_pkg.suspend_supplier.sql']);
    expect(out.map((s) => s.componentId)).toEqual(['2']);
  });
  it('ignores names too short to be meaningful', () => {
    expect(suggestFiles([c('1', 'API')], ['src/api.ts'])).toEqual([]);
  });
});
