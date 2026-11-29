# ERP-Tiendas

Sistema ERP para pequeños locales comerciales (minimarkets, botillerías, barberías), construido como **monolito modular**. El núcleo es un motor de inventariado con historial inmutable (kardex), sobre el que se apoyan ventas, clientes y auditoría, más módulos opcionales por rubro (agenda, caja, compras) que cada negocio activa según lo que necesite.

## 🎯 Qué resuelve

Un mismo negocio puede combinar funcionalidades de más de un rubro (ej. una barbería que también vende productos con inventario). En vez de sistemas separados por tipo de negocio, hay un núcleo común y módulos de vertical que se activan o no por negocio, vía feature flags — sin duplicar lógica de usuarios, clientes o auditoría entre "mundos" distintos.

## 🛠️ Stack

- **Backend:** NestJS (Node.js) — monolito modular, TypeScript estricto.
- **Base de datos:** PostgreSQL 15+, con TypeORM (Data Mapper).
- **Caché y colas:** Redis.
- **Infraestructura:** Docker / Docker Compose.
- **Frontend (proyectado):** React, Tailwind CSS, shadcn/ui.

## 🏗️ Arquitectura, en breve

- Cada dominio de negocio es un módulo NestJS aislado, comunicado con el resto solo vía servicios exportados — nada de dependencias circulares ni acceso directo a repositorios de otro módulo.
- El sistema es **single-tenant** (una instancia = un negocio), pero modular por dentro: módulos como agenda, caja o compras se habilitan por negocio mediante `business_modules` (feature flags manuales), no por un "tipo de negocio" fijo.
- `inventory_kardex` es estrictamente **inmutable** (solo `INSERT`): el stock nunca se pisa, se calcula a partir del historial de movimientos.
- Toda operación crítica multi-paso (ej. una venta que genera detalle + movimiento de kardex) corre dentro de una transacción `QueryRunner` con rollback completo.
- Mutaciones sobre entidades críticas quedan auditadas en `audit_logs` (snapshots `old_data`/`new_data` en JSONB).

El detalle completo — diccionario de datos, reglas de negocio, estructura de carpetas y decisiones de producto ya tomadas (venta de productos a granel sin escaneo, panel de administración protegido, roadmap de módulos) — vive en [CLAUDE.md](CLAUDE.md).

## 📦 Estado actual

Proyecto en fase inicial: la arquitectura y el modelo de datos están definidos y documentados en `CLAUDE.md`. El scaffold del backend (NestJS + Docker + entidades TypeORM) está en construcción.

## 🚀 Instalación

Pendiente — se agrega `START.md` con los pasos de instalación y levantamiento de servicios una vez que el setup con Docker esté verificado funcionando de punta a punta.

## 📖 Documentación

- [CLAUDE.md](CLAUDE.md) — arquitectura, diccionario de datos y reglas de negocio (fuente de verdad del proyecto).
- `START.md` — instalación y levantamiento de servicios (próximamente).

## Licencia

[MIT](LICENSE)
