# Mis cuentas

App web para registrar gastos al momento y ver cómo va el mes: cuánto tienes hasta el próximo ingreso, tu tope del mes, tu día más bajo, un gráfico del mes con tu gasto día a día contra el tope, cuánto tienes que conseguir y si vas al día con los pagos fijos. Inicio muestra un número por tema; el detalle se abre al tocarlo. Con las flechas del mes se proyectan los meses que vienen.

## Privacidad

Los datos se guardan solo en el navegador del teléfono (`localStorage`, con una copia en IndexedDB por si el teléfono cierra la app antes de escribirlos). La app no tiene servidor ni envía nada. Este repositorio tiene solo el programa.

## Instalar en Android

1. Abre la página en Chrome.
2. Menú ⋮ → **Agregar a la pantalla principal** (o **Instalar app**).
3. En **Ajustes**, importa tu archivo de plan (`.json`).

## Diseños

En **Ajustes → Diseño** se elige entre tres: **Fresco** (claro, azul), **Noche** (oscuro, verde lima) y **Coral** (cálido). La elección se guarda en el teléfono, aparte de los datos.

## Meta para salir de las tarjetas

El archivo de plan puede traer un bloque `meta`, que se arma en la computadora:

- `series`: lo que se debe al cierre de cada mes en cada escenario (solo como referencia; la app no lo dibuja).
- `pagos`: cuánto pagar a cada tarjeta cada mes.
- `extra`: cuánto ganar por fuera cada mes. La app lo divide entre los días del mes para dar la meta diaria.
- `real`: lo que se debía de verdad al cierre de cada mes. Se anota al cuadrar.
- `categoriaExtra`: la categoría de ingreso donde se registra lo ganado por fuera.

Lo ganado por fuera primero cubre lo que le falta al mes. Lo que sobre se aparta para el abono extra a las tarjetas que pide la meta del mes, y no sube el tope para gastar.

## Registrar y cambiar

- Lo que se está registrando queda en borrador hasta guardarlo o descartarlo, aunque se cierre la app.
- Un gasto se puede separar por ítems (`items: [{nombre, monto}]`); el monto es la suma.
- Si llega o se paga menos de lo planeado, se puede dar por completo (`completo: true`).
- Cambiar un monto del plan o del presupuesto vale desde el mes actual (o el siguiente, si ya se pagó); los meses pasados conservan el suyo en `antes: [{al, ...}]`.
- Borrar e importar se pueden deshacer.
- Al tocar algo se ve su detalle; cada renglón cambia solo ese dato.

## Gráfico del mes

La proyección es el presupuesto del mes repartido por día y no cambia con lo gastado. La línea de gasto debe ir por debajo; si la pasa, sale en rojo.

## Fotos

Se toman desde la app o se eligen de la galería. Cada movimiento puede llevar una foto (por ejemplo, el recibo). La app la achica antes de guardarla y la deja en el teléfono (IndexedDB), aparte de los datos. La copia de respaldo incluye las fotos, y al importarla vuelven.

## Copias y cuadre

**Ajustes → Recordatorios de pago** descarga un `.ics` con los pagos de tres meses, sin montos.

**Ajustes → Descargar copia** guarda un `.json` con todo. Al importarlo de nuevo, se conservan los movimientos registrados después de exportar esa copia.

## Licencias de terceros

- Íconos: [Lucide](https://lucide.dev), licencia ISC (aviso en `iconos.js`).
- Tipografía: [Nunito](https://github.com/googlefonts/nunito), SIL Open Font License 1.1 (`fonts/OFL.txt`).
