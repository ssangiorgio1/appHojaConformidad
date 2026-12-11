"""Arma un .xlsx por técnico con los trabajos del mes. Lo llama scripts/exportarTrabajosMensual.ts (ahí está la explicación de las reglas).
Uso: python exportarTrabajosMensual.py <datos.json> <carpeta de salida>
"""
import datetime
import json
import re
import sys
import unicodedata

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

data = json.load(open(sys.argv[1], encoding='utf-8'))
outdir = sys.argv[2]
mes = data['mes']  # AAAA-MM
anio, mm = int(mes[:4]), int(mes[5:])
MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']

HEAD = ['Fecha', 'Nombre del cliente', 'Patente', 'Unidad', 'Tipo de servicio', 'Equipo instalado (N°)', 'IMEI instalado',
        'Equipo retirado / desinstalado (N°)', 'Odómetro / horómetro', 'Acta', 'Ticket', 'Observaciones']
WID = [11, 42, 13, 16, 40, 16, 18, 20, 20, 25, 10, 65]
HEAD_F = ['Fecha', 'Nombre del cliente', 'Patente', 'Unidad', 'Tipo de visita', 'Estado', 'Reprogramada para']
TIPO_F = {'no_encontrada': 'Visita fallida – unidad no encontrada', 'pre_cancelado': 'Visita fallida – PRE cancelado',
          'llegada_tarde': 'Reprogramada – llegada tarde (sin cargo)', 'requiere_otro_tecnico': 'Derivada a otro técnico',
          'reprogramado_cliente': 'Visita fallida – reprogramada a pedido del cliente'}
ESTADO_F = {'pendiente_reprogramar': 'Pendiente de reprogramar', 'propuesta_pendiente': 'Propuesta pendiente', 'rechazada': 'Propuesta rechazada',
            'reprogramada': 'Reprogramada', 'cancelada': 'Cancelada'}
YEL = PatternFill('solid', fgColor='FFF2CC')
TRIVIAL = re.compile(r'^(sin (observaciones|novedades?|novedad)|son observaciones|sin obs\.?)\s*\.?$', re.I)
RAZON = {'equipo_danado': ' (equipo dañado)', 'pantalla_danada': ' (pantalla dañada)', 'actualizacion_4g': ' (3G a 4G)',
         'gps_a_pantalla': ' (GPS a Pantalla)', 'pantalla_a_gps': ' (Pantalla a GPS)', 'orden_interna': ' (orden interna)'}
MOTIVO = {'reparacion_equipo': 'reparación de equipo', 'reinicio_manual': 'revisión y reinicio manual',
          'actualizacion_firmware': 'actualización de firmware', 'revisar_ramales': 'revisión de ramales / cableado',
          'cambio_sensor_modulo': 'cambio o reparación de sensor / módulo', 'otro': None}


def clean(t):
    t = re.sub(r'\s+', ' ', (t or '')).strip()
    return None if (not t or TRIVIAL.match(t)) else t


def punt(t):
    return t if t[-1] in '.!?' else t + '.'


def patente(s):
    s = (s or '').upper()
    m = re.search(r'(?<![A-Z0-9])([A-Z]{2})\s?(\d{3})\s?([A-Z]{2})(?![A-Z0-9])', s)
    if m:
        return m.group(0), f'{m.group(1)} {m.group(2)} {m.group(3)}'
    m = re.search(r'(?<![A-Z0-9])([A-Z]{3})\s?(\d{3})(?![A-Z0-9])', s)
    if m:
        return m.group(0), f'{m.group(1)} {m.group(2)}'
    return None, None


def split_unidad(mat):
    raw, pat = patente(mat)
    if pat:
        rest = (mat or '').upper().replace(raw, ' ')
        rest = re.sub(r'\bPATENTE\b', ' ', rest)
        rest = re.sub(r'[\s\-–]+', ' ', rest).strip(' -')
        rest = re.sub(r'^M(?=\d{3}-)', '', rest)
        return pat, rest or None
    return None, (mat or '').strip() or None


def fmt_num(v):
    v = str(v or '').strip()
    if not v:
        return None
    if re.fullmatch(r'\d+(\.\d+)?', v):
        ent, _, dec = v.partition('.')
        return f'{int(ent):,}'.replace(',', '.') + (',' + dec if dec else '')
    return v


def odometro(h):
    hs = (h['horometro'] or '').strip()
    o = (h['odometro'] or '').strip()
    if hs:
        n = fmt_num(hs)
        return f'{n} hs' if re.fullmatch(r'[\d.,]+', n) else n
    if not o:
        return None
    n = fmt_num(o)
    if not re.fullmatch(r'[\d.,]+', n):
        return n
    return f'{n} hs' if h['tipoUnidad'] == 'otro_equipo' else f'{n} km'


def fdate(f):
    return f'{f[8:]}/{f[5:7]}/{f[:4]}'


def fila(h):
    t, cu = h['tipoServicio'], h['cuRol']
    obs, amarillo = [], False
    inst_n = inst_imei = ret = None
    pat, uni = split_unidad(h['matricula'])
    if t == 'instalacion':
        tipo = 'Instalación'
        inst_n, inst_imei = h['modelo'] or None, h['imei'] or None
        if h['instalados']:
            obs.append('Elementos instalados: ' + ', '.join(h['instalados']) + '.')
        if h['status'] != 'completo':
            tipo += ' – SIN TERMINAR'
            obs.append('Sin POST en la app (la hoja quedó pendiente de POST).')
            amarillo = True
    elif t == 'desinstalacion':
        tipo = 'Desinstalación'
        ret = h['modelo'] or None
        if h['retirados']:
            obs.append('Elementos adicionales retirados: ' + ', '.join(h['retirados']) + '.')
        if h['equipoRetiradoSinSerie']:
            obs.append('Retirado sin N° de serie: ' + h['equipoRetiradoSinSerie'] + '.')
    elif t == 'cambio_unidad':
        if cu == 'origen':
            tipo = 'Cambio de unidad – retiro en origen'
            ret = h['modelo'] or None
            if h['retirados']:
                obs.append('Elementos adicionales retirados: ' + ', '.join(h['retirados']) + '.')
        else:
            tipo = 'Cambio de unidad – instalación en destino'
            inst_n, inst_imei = h['modelo'] or None, h['imei'] or None
            if h['instalados']:
                obs.append('Elementos instalados: ' + ', '.join(h['instalados']) + '.')
        p = h['pareja']
        if p:
            obs.append(f"Vinculada al acta {'de destino' if cu == 'origen' else 'de origen'} {p['codigoActa']} ({fdate(p['fecha'])}).")
    else:  # reparacion
        if h['motivo'] == 'cambio_equipo' or h['modeloInstalado']:
            tipo = 'Intervención – cambio de equipo' + RAZON.get(h['razon'], '')
            ret = h['modelo'] or None
            inst_n, inst_imei = h['modeloInstalado'] or None, h['imeiInstalado'] or None
        else:
            et = MOTIVO.get(h['motivo'])
            tipo = 'Intervención' + (f' – {et}' if et else '')
            if h['motivo'] == 'actualizacion_firmware' and h['actualizacionSobre']:
                tipo += f" ({h['actualizacionSobre']})"
            if h['modelo']:
                obs.append(f"No se cambió el equipo GPS: el de la unidad es {h['modelo']}" + (f" (IMEI {h['imei']})" if h['imei'] else '') + '.')
        if h['actualizacionNumero']:
            obs.append(f"N° de la pantalla actualizada: {h['actualizacionNumero']}.")
        if h['intervenidos']:
            obs.append('Elementos reemplazados/reparados: ' + '; '.join(h['intervenidos']) + '.')
        if h['instalados']:
            obs.append('Elementos instalados: ' + ', '.join(h['instalados']) + '.')
        det = clean(h['diagnostico'])
        if det:
            obs.append('Diagnóstico: ' + punt(det))
    if h['unidadNoRevisable']:
        obs.append('Unidad no revisable (checklist omitido): ' + str(h['unidadNoRevisable'].get('motivo', '')) + (' – ' + h['unidadNoRevisable']['detalle'] if h['unidadNoRevisable'].get('detalle') else '') + '.')
    if h['extravio']:
        obs.append('Equipo extraviado: ' + str(h['extravio'].get('detalle', '')) + '.')
        amarillo = True
    pre, post = clean(h['preObs']), clean(h['postObs'])
    if post and pre and post.lower() == pre.lower():
        pre = None
    if pre:
        obs.append('PRE: ' + punt(pre))
    if post:
        obs.append('POST: ' + punt(post))
    if h['ubicacion'].strip():
        obs.append('Ubicación del equipo: ' + h['ubicacion'].strip() + '.')
    if h['tecnicoPost'] and h['tecnicoPost'] != h['tecnicoPre']:
        obs.append(f"PRE: {h['tecnicoPre']}; POST cerrado por {h['tecnicoPost']}.")
    if h['madrugada']:
        obs.append(f"Madrugada: hecho el {fdate(h['fecha'])} a las {h['hora']}; cuenta como servicio del día anterior.")
    return dict(sort=(h['fecha'], h['hora']), amarillo=amarillo,
                row=[fdate(h['fecha']), h['cliente'] or None, pat, uni, tipo, inst_n, inst_imei, ret, odometro(h), h['codigoActa'], str(h.get('ticket') or '') or None, ' '.join(obs) or None])


def slug(s):
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^A-Za-z0-9]+', '_', s).strip('_')


vistos = []
for tec in data['tecnicos']:
    nombre, hojas, fallidas = tec['nombre'], tec['hojas'], tec.get('fallidas', [])
    if not hojas and not fallidas:
        vistos.append((nombre, 0, None, 0))
        continue
    fs = sorted((fila(h) for h in hojas), key=lambda f: f['sort'])
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Trabajos'
    ws.append(HEAD)
    for c in ws[1]:
        c.font = Font(name='Arial', bold=True, color='FFFFFF')
        c.fill = PatternFill('solid', fgColor='1F4E78')
        c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    for f in fs:
        ws.append(f['row'])
        r = ws.max_row
        for c in ws[r]:
            c.font = Font(name='Arial')
            c.alignment = Alignment(vertical='top', wrap_text=True)
        if f['amarillo']:
            ws.cell(r, 12).fill = YEL
    n = ws.max_row
    for i, w in enumerate(WID, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = 'A2'
    ws.auto_filter.ref = f'A1:L{n}'
    fechas = [datetime.date.fromisoformat(h['fecha']) for h in hojas] or [datetime.date.fromisoformat(x['fecha']) for x in fallidas]
    a, b = min(fechas), max(fechas)
    mad = sum(1 for h in hojas if h['madrugada'])
    if fallidas:
        ws.append([])
        ws.append([f'Visitas fallidas y reprogramaciones ({len(fallidas)})'])
        ws.cell(ws.max_row, 1).font = Font(name='Arial', bold=True, size=12)
        ws.append(HEAD_F + [None] * 3 + ['Ticket', 'Motivo'])
        for c in list(ws[ws.max_row][:7]) + [ws.cell(ws.max_row, 11), ws.cell(ws.max_row, 12)]:
            c.font = Font(name='Arial', bold=True, color='FFFFFF')
            c.fill = PatternFill('solid', fgColor='7F3F00')
            c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        for x in sorted(fallidas, key=lambda x: x['fecha']):
            pat, uni = split_unidad(x['unidad'])
            rp = x['reprogramadaPara']
            rp_txt = f'{rp[8:10]}/{rp[5:7]}/{rp[:4]}' if rp else None
            motivo = x['motivo'] + (f" Cancelada: {x['motivoCancelacion']}" if x['motivoCancelacion'] else '')
            ws.append([fdate(x['fecha']), x['cliente'] or None, pat, uni if pat else (x['unidad'] or None), TIPO_F.get(x['tipo'], x['tipo']),
                       ESTADO_F.get(x['estado'], x['estado']), rp_txt, None, None, None, str(x.get('ticket') or '') or None, motivo or None])
            for c in ws[ws.max_row]:
                c.font = Font(name='Arial')
                c.alignment = Alignment(vertical='top', wrap_text=True)
    ws.append([])
    ws.append([f'Técnico: {nombre} · Servicios de {MESES_LARGO[mm - 1]} {anio} ({DIAS[a.weekday()]} {a:%d/%m/%Y} al {DIAS[b.weekday()]} {b:%d/%m/%Y}) · Total: {len(hojas)} · Visitas fallidas: {len(fallidas)} · Fuente: BDD en modo solo lectura (actas e incidencias de la app).'])
    ws.append(['Los servicios de madrugada (00:00 a 05:59) cuentan como del día anterior; la fecha de la columna A es la real y se aclara en Observaciones.'
               + (f' En este archivo: {mad}.' if mad else '')])
    ws.append(['En amarillo: dato a confirmar (hoja sin terminar o equipo extraviado).'])
    ws.cell(ws.max_row, 1).fill = YEL
    for r in range(n + 2 + (len(fallidas) + 3 if fallidas else 0), ws.max_row + 1):
        ws.cell(r, 1).font = Font(name='Arial')
        ws.cell(r, 1).alignment = Alignment(wrap_text=False)
    fn = f'Trabajos_{slug(nombre)}_{MESES[mm - 1]}{anio}.xlsx'
    wb.save(f'{outdir}/{fn}')
    vistos.append((nombre, len(hojas), mad, len(fallidas)))

print(f'{"Técnico":28} {"Servicios":>9} {"Madrugada":>9} {"Fallidas":>9}')
for nombre, n, mad, nf in vistos:
    print(f'{nombre:28} {n:>9} {(mad if mad is not None else "-"):>9} {nf:>9}' + ('   (sin servicios: no se generó archivo)' if n == 0 and nf == 0 else ''))
