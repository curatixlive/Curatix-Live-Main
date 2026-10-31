"""The buyer's GST tax invoice, in the ORGANISER's name, as a one-page PDF."""

from __future__ import annotations

import io

from apps.booking.receipt_pdf import _rupees


def build_invoice_pdf(invoice, *, buyer_name: str, buyer_email: str, event_title: str) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas

    buffer = io.BytesIO()
    width, height = A4
    pdf = canvas.Canvas(buffer, pagesize=A4)
    pdf.setTitle(f"Tax invoice {invoice.number}")
    left, right, y = 20 * mm, width - 20 * mm, height - 22 * mm

    pdf.setFont("Helvetica-Bold", 16)
    pdf.drawString(left, y, "TAX INVOICE")
    pdf.setFont("Helvetica", 9)
    pdf.drawRightString(right, y, f"Invoice no. {invoice.number}")
    y -= 5 * mm
    pdf.drawRightString(right, y, f"Date {invoice.issued_at:%d %b %Y}")

    y -= 12 * mm
    pdf.setFont("Helvetica-Bold", 10)
    pdf.drawString(left, y, invoice.seller_legal_name)
    pdf.setFont("Helvetica", 9)
    for line in [
        *invoice.seller_address.splitlines(),
        invoice.seller_state,
        f"GSTIN {invoice.seller_gstin}",
    ]:
        if line.strip():
            y -= 4.5 * mm
            pdf.drawString(left, y, line.strip()[:95])

    y -= 10 * mm
    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawString(left, y, "Billed to")
    pdf.setFont("Helvetica", 9)
    for line in (buyer_name, buyer_email):
        if line:
            y -= 4.5 * mm
            pdf.drawString(left, y, line[:95])

    rate = f"{invoice.gst_rate_bps / 100:g}%"
    rows = [
        (f"Tickets: {event_title}"[:70], _rupees(invoice.taxable_minor)),
        (f"GST @ {rate}", _rupees(invoice.gst_minor)),
    ]
    y -= 12 * mm
    pdf.line(left, y + 3 * mm, right, y + 3 * mm)
    for label, amount in rows:
        pdf.drawString(left, y, label)
        pdf.drawRightString(right, y, amount)
        y -= 6 * mm
    if invoice.platform_fee_minor:
        pdf.drawString(left, y, "Curatix booking fee (billed by Curatix, not part of this supply)")
        pdf.drawRightString(right, y, _rupees(invoice.platform_fee_minor))
        y -= 6 * mm
    pdf.line(left, y + 3 * mm, right, y + 3 * mm)
    pdf.setFont("Helvetica-Bold", 10)
    pdf.drawString(left, y - 2 * mm, "Total paid")
    pdf.drawRightString(right, y - 2 * mm, _rupees(invoice.total_minor))

    pdf.setFont("Helvetica", 8)
    pdf.drawString(left, 18 * mm, f"Issued on behalf of {invoice.seller_legal_name} by Curatix.")
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
