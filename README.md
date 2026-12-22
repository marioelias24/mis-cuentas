# Mis cuentas

App web para registrar gastos al momento y ver cómo va el mes: cuánto puedes gastar como máximo (tu tope), un gráfico del mes con tu gasto día a día contra el tope, cuánto tienes que conseguir y si vas al día con los pagos fijos. Inicio muestra un número por tema; el detalle se abre al tocarlo. Con las flechas del mes se proyectan los meses que vienen.

## Privacidad

Los datos se guardan solo en el navegador del teléfono (`localStorage`). La app no tiene servidor ni envía nada. Este repositorio tiene solo el programa.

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

## Fotos

Cada movimiento puede llevar una foto (por ejemplo, el recibo). La app la achica antes de guardarla y la deja en el teléfono (IndexedDB), aparte de los datos. La copia de respaldo incluye las fotos, y al importarla vuelven.

## Copias y cuadre

**Ajustes → Descargar copia** guarda un `.json` con todo. Al importarlo de nuevo, se conservan los movimientos registrados después de exportar esa copia.

## Licencias de terceros

- Íconos: [Lucide](https://lucide.dev), licencia ISC (aviso en `iconos.js`).
- Tipografía: [Nunito](https://github.com/googlefonts/nunito), SIL Open Font License 1.1 (`fonts/OFL.txt`).
