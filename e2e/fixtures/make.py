"""Makes the invented company files the tests use: python3 e2e/fixtures/make.py"""
import os, struct, zlib
from docx import Document
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor, Inches
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table

HERE = os.path.dirname(os.path.abspath(__file__))
def png(path, w=160, h=48, rgb=(122, 31, 61)):
    raw = b''.join(b'\0' + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))

def field(p, code):
    for kind, text in (('begin', None), (None, code), ('separate', None), ('t', '1'), ('end', None)):
        r = p.add_run()
        if kind == 't': r.text = text; continue
        e = OxmlElement('w:fldChar' if kind else 'w:instrText')
        if kind: e.set(qn('w:fldCharType'), kind)
        else: e.text = text; e.set(qn('xml:space'), 'preserve')
        r._r.append(e)

def shade(cell, fill):
    e = OxmlElement('w:shd'); e.set(qn('w:val'), 'clear'); e.set(qn('w:color'), 'auto'); e.set(qn('w:fill'), fill); cell._tc.get_or_add_tcPr().append(e)

def table(d, titles, example=None):
    t = d.add_table(rows=1, cols=len(titles)); t.style = 'Table Grid'
    for c, x in zip(t.rows[0].cells, titles):
        c.text = ''; r = c.paragraphs[0].add_run(x); r.bold = True; r.font.color.rgb = RGBColor(255, 255, 255); shade(c, '7A1F3D')
    if example:
        for c, x in zip(t.add_row().cells, example): c.text = x
    return t

def base(font='Georgia'):
    d = Document()
    d.styles['Normal'].font.name = font; d.styles['Normal'].font.size = Pt(11)
    for n in (1, 2, 3):
        s = d.styles[f'Heading {n}']; s.font.name = font; s.font.color.rgb = RGBColor(0x7A, 0x1F, 0x3D)
        s.element.rPr.rFonts.set(qn('w:asciiTheme'), ''); [s.element.rPr.rFonts.attrib.pop(k) for k in list(s.element.rPr.rFonts.attrib) if 'Theme' in k]
        s.element.rPr.rFonts.set(qn('w:ascii'), font); s.element.rPr.rFonts.set(qn('w:hAnsi'), font)
    return d

def brd():
    logo = '/tmp/logo.png'; png(logo)
    d = base(); s = d.sections[0]
    s.header.paragraphs[0].add_run().add_picture(logo, width=Inches(1)); s.header.paragraphs[0].add_run('  Harbour Bank    [Project Name]')
    s.footer.paragraphs[0].add_run('Confidential. Version <Version>. Page '); field(s.footer.paragraphs[0], ' PAGE ')
    t = d.add_paragraph(style='Title')
    # Word often splits what looks like one word into several runs.
    for x in ('Business Requirements: <Pro', 'ject Na', 'me>'): t.add_run(x)
    d.add_paragraph('Prepared for the steering committee on {{date}}. Reference [Contract Ref].')
    d.add_paragraph('Table of Contents', style='TOC Heading') if 'TOC Heading' in [x.name for x in d.styles] else d.add_paragraph('Contents')
    field(d.add_paragraph(), ' TOC \\o "1-3" \\h '); d.add_page_break()
    d.add_heading('1. Purpose of this document', 1); d.add_paragraph('<Describe in two sentences why this document exists and who approves it.>')
    d.add_heading('2. Business need', 1)
    d.add_heading('2.1 Problem', 2); d.add_paragraph('Explain the problem the business faces today.')
    d.add_heading('2.2 Goals', 2); d.add_paragraph('List the goals. Each goal must be measurable.', style='List Bullet')
    d.add_heading('3. Regulatory statement', 1); d.add_paragraph('Harbour Bank keeps records for seven years, as required by its regulator.')
    d.add_heading('4. Business requirements', 1); d.add_paragraph('One row for each requirement.')
    table(d, ['Req ID', 'Requirement', 'MoSCoW priority', 'Regulatory reference'], ['BR-1', 'Example', 'Must', 'REG 12'])
    wide = d.add_section(WD_SECTION.NEW_PAGE); wide.orientation = WD_ORIENT.LANDSCAPE; wide.page_width, wide.page_height = wide.page_height, wide.page_width
    d.add_heading('5. Applications affected', 1); table(d, ['System', 'Platform', 'Business owner'])
    d.add_heading('6. Sign-off', 1); table(d, ['Name', 'Designation', 'Signature', 'Date'])
    d.save(f'{HERE}/harbour-brd.docx')

def signoff():
    d = base('Arial'); d.add_paragraph('Sign-off sheet for {{document}}', style='Title')
    d.add_heading('Statement', 1); d.add_paragraph('The people below accept version {{version}} of this document.')
    d.add_heading('Approvers', 1); table(d, ['Role', 'Approver', 'Decision', 'Date', 'Signature'])
    d.save(f'{HERE}/harbour-signoff.docx')

def plain():
    d = Document()
    for title, text in (('1. Overview', 'What the change is.'), ('2. Design', 'How it works.'), ('2.1 Data', 'Tables that change.')):
        d.add_paragraph().add_run(title).bold = True; d.add_paragraph(text)
    d.save(f'{HERE}/no-heading-styles.docx')

def sheet(name, titles, examples, per_step=False):
    w = Workbook(); cover = w.active; cover.title = 'Read me'; cover['A1'] = 'How to use this workbook'
    s = w.create_sheet('Test Cases & Results'); s['A1'] = 'Harbour Bank test cases: {{project}}'; s['A1'].font = Font(bold=True, size=16, color='7A1F3D'); s.merge_cells('A1:D1')
    s['A2'] = 'Prepared on'; s['B2'] = '[Date]'
    side = Side(style='thin', color='999999'); edge = Border(left=side, right=side, top=side, bottom=side)
    for i, t in enumerate(titles, 1):
        c = s.cell(4, i, t); c.font = Font(bold=True, color='FFFFFF'); c.fill = PatternFill('solid', fgColor='7A1F3D'); c.border = edge; s.column_dimensions[c.column_letter].width = 24
        for r, ex in enumerate(examples, 5):
            x = s.cell(r, i, ex[i - 1]); x.border = edge; x.fill = PatternFill('solid', fgColor='FBF3F5')
    s.freeze_panes = 'A5'
    if 'Result' in titles or 'Status' in titles:
        col = s.cell(4, titles.index('Result' if 'Result' in titles else 'Status') + 1).column_letter
        v = DataValidation(type='list', formula1='"Not run,Pass,Fail,Blocked"'); s.add_data_validation(v); v.add(f'{col}5:{col}{4 + len(examples)}')
    if not per_step: s.add_table(Table(displayName='Cases', ref=f'A4:{s.cell(4, len(titles)).column_letter}{4 + len(examples)}'))
    w.save(f'{HERE}/{name}')

brd(); signoff(); plain()
sheet('harbour-tests.xlsx', ['TC #', 'Test Scenario', 'Preconditions', 'Test Steps', 'Test Data', 'Expected Result', 'Priority', 'Result', 'Req Ref'],
      [['HB-7', 'Clerk enters a payment above the limit', 'Clerk is signed in', '1. Open Payments\n2. Enter 6,000\n3. Save', 'Supplier 1001', 'The payment waits for a manager', 'P1', 'Pass', 'Hold large payments'],
       ['HB-8', 'Clerk enters a payment below the limit', 'Clerk is signed in', '1. Open Payments 2. Enter 100 3. Save', 'Supplier 1001', 'The payment is sent', 'Low', '', 'FS 4.2']])
sheet('harbour-tests-by-step.xlsx', ['Test Case ID', 'Test Case Description', 'Step No', 'Step Action', 'Expected Result', 'Status'],
      [['S-1', 'Approve a payment', 1, 'Open the payment', 'It opens', ''], ['', '', 2, 'Press Approve', 'It is approved', ''], ['S-2', 'Reject a payment', 1, 'Press Reject', 'It is rejected', 'Fail']], True)
