# Generates SYNTHETIC Wise statements (no real data): USD and IDR balances, fees included and
# separate, with running balances that add up. Shape follows tools/csv-shape.mjs on real exports.
#   python3 tools/wise-fixtures.py apps/api/src/app/imports/parsers/fixtures
import csv, io, sys
from decimal import Decimal as D
out = sys.argv[1]
HEADER = ["TransferWise ID","Date","Date Time","Amount","Currency","Description","Payment Reference","Running Balance","Exchange From","Exchange To","Exchange Rate","Payer Name","Payee Name","Payee Account Number","Merchant","Card Last Four Digits","Card Holder Full Name","Attachment","Note","Total fees","Exchange To Amount","Transaction Type","Transaction Details Type"]

# (id, datetime, kind, data) oldest first
conversions = [  # usd principal, fee, rate
  ("BALANCE-1000000001", "10-11-2026 03:12:45.120", D("100.00"), D("0.62"), D("16500.00000")),
  ("BALANCE-1000000002", "20-11-2026 11:40:02.007", D("200.00"), D("1.05"), D("16480.50000")),
  ("BALANCE-1000000003", "05-12-2026 23:59:59.999", D("50.00"),  D("0.40"), D("16510.00000")),
]
transfers = [  # id, dt, idr principal, fee, payee, account, reference
  ("TRANSFER-1000000011", "11-11-2026 08:00:00.000", D("500000.00"), D("9500.00"), "Made Wirawan", "123456789012345678", ""),
  ("TRANSFER-1000000012", "15-11-2026 14:30:10.500", D("3000000.00"), D("12000.00"), "Kos Seminyak Indah, CV", "1234567890123456789", "RENT NOV 2026"),
  ("TRANSFER-1000000013", "21-11-2026 19:05:00.000", D("150000.00"), D("0.00"), "Ketut", "123456789012345670", ""),
  ("TRANSFER-1000000014", "01-12-2026 09:00:00.000", D("3000000.00"), D("12000.00"), "Kos Seminyak Indah, CV", "1234567890123456789", ""),
  ("TRANSFER-1000000015", "06-12-2026 10:15:30.250", D("750000.00"), D("9500.00"), "Bali Surf School", "123456789012345671", ""),
]
returns = [("TRANSFER-1000000015", "08-12-2026 02:00:00.000", D("750000.00"), D("9500.00"))]
def date(dt): return dt.split(" ")[0]
def later(dt):  # a separate fee row is stamped a moment after its operation
  return dt[:-3] + f"{min(int(dt[-3:]) + 400, 999):03d}"
def row(**kw):
  r = {h: "" for h in HEADER}; r.update(kw); return r

def build(separate):
  usd, idr = [], []
  usd_bal, idr_bal = D("1000.00"), D("5000000.00")
  events = [("c",)+c for c in conversions] + [("t",)+t for t in transfers] + [("r",)+r for r in returns]
  events.sort(key=lambda e: (e[2][6:10], e[2][3:5], e[2][0:2], e[2][11:]))
  for e in events:
    if e[0] == "c":
      _, id_, dt, principal, fee, rate = e
      idr_amount = (principal * rate).quantize(D("0.01"))
      desc = f"Converted {principal:,.2f} USD to {idr_amount:,.2f} IDR"
      common = dict(Date=date(dt), **{"Date Time": dt, "Exchange From": "USD", "Exchange To": "IDR", "Exchange Rate": f"{rate:.5f}", "Exchange To Amount": f"{idr_amount:.2f}", "Transaction Details Type": "CONVERSION"})
      if separate:
        usd_bal -= principal
        usd.append(row(**{"TransferWise ID": id_, "Amount": f"-{principal:.2f}", "Currency": "USD", "Description": f"{desc} (fee: {fee:,.2f} USD)", "Running Balance": f"{usd_bal:.2f}", "Total fees": f"{fee:.2f}", "Transaction Type": "DEBIT"}, **common))
        usd_bal -= fee
        usd.append(row(**{"TransferWise ID": "FEE-"+id_, "Date": date(dt), "Date Time": later(dt), "Amount": f"-{fee:.2f}", "Currency": "USD", "Description": f"Fee for converting {principal:,.2f} USD to IDR", "Running Balance": f"{usd_bal:.2f}", "Total fees": f"{fee:.2f}", "Transaction Type": "DEBIT", "Transaction Details Type": "CONVERSION"}))
      else:
        usd_bal -= principal + fee
        usd.append(row(**{"TransferWise ID": id_, "Amount": f"-{principal+fee:.2f}", "Currency": "USD", "Description": desc, "Running Balance": f"{usd_bal:.2f}", "Total fees": f"{fee:.2f}", "Transaction Type": "DEBIT"}, **common))
      idr_bal += idr_amount
      idr.append(row(**{"TransferWise ID": id_, "Amount": f"{idr_amount:.2f}", "Currency": "IDR", "Description": desc, "Running Balance": f"{idr_bal:.2f}", "Total fees": "0.00", "Transaction Type": "CREDIT", "Attachment": "https://wise.com/example/attachment/0000000000000000000000000000000000000"}, **common))
    elif e[0] == "r":
      _, id_, dt, principal, fee = e
      idr_bal += principal + fee  # Wise refunds the fee too (checked on real files)
      idr.append(row(**{"TransferWise ID": id_, "Date": date(dt), "Date Time": dt, "Amount": f"{principal+fee:.2f}", "Currency": "IDR", "Description": f"Sent money to Bali Surf School (fee: {fee:,.2f} IDR)" if separate else "Sent money to Bali Surf School", "Running Balance": f"{idr_bal:.2f}", "Total fees": f"{fee:.2f}", "Transaction Type": "CREDIT", "Transaction Details Type": "TRANSFER"}))
    else:
      _, id_, dt, principal, fee, payee, account, ref = e
      desc = f"Sent money to {payee}"
      base = {"TransferWise ID": id_, "Date": date(dt), "Date Time": dt, "Currency": "IDR", "Description": desc, "Payment Reference": ref, "Payee Name": payee, "Payee Account Number": account, "Transaction Type": "DEBIT", "Transaction Details Type": "TRANSFER", "Total fees": f"{fee:.2f}"}
      if separate and fee > 0:
        idr_bal -= principal
        idr.append(row(**{**base, "Description": f"{desc} (fee: {fee:,.2f} IDR)"}, Amount=f"-{principal:.2f}", **{"Running Balance": f"{idr_bal:.2f}"}))
        idr_bal -= fee
        idr.append(row(**{"TransferWise ID": "FEE-"+id_, "Date": date(dt), "Date Time": later(dt), "Amount": f"-{fee:.2f}", "Currency": "IDR", "Description": f"Wise Charges for: {id_}", "Running Balance": f"{idr_bal:.2f}", "Payee Name": "Wise", "Total fees": f"{fee:.2f}", "Transaction Type": "DEBIT", "Transaction Details Type": "TRANSFER"}))
      else:
        idr_bal -= principal + fee
        idr.append(row(**base, Amount=f"-{principal+fee:.2f}", **{"Running Balance": f"{idr_bal:.2f}"}))
  return usd[::-1], idr[::-1]  # Wise lists newest first

for separate, suffix in ((False, "fees-included"), (True, "fees-separate")):
  for cur, rows in zip(("usd", "idr"), build(separate)):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=HEADER, lineterminator="\n", quoting=csv.QUOTE_MINIMAL)
    w.writeheader(); w.writerows(rows)
    open(f"{out}/wise-{cur}-{suffix}.csv", "w").write(buf.getvalue())
