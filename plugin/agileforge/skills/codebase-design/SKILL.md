---
name: codebase-design
description: Úsala cuando vayas a estructurar módulos, capas o carpetas de una funcionalidad nueva, decidir dónde vive una lógica o refactorizar la arquitectura de PHP 8.2 o del servidor MCP en TypeScript buscando módulos profundos y fáciles de probar.
title: "Diseño de código y arquitectura"
category: engineering
level: Principal
status: active
tags: ["AgileForge","engineering","arquitectura"]
---
<!-- af-audit: familia-4 -->

# Diseño de código y arquitectura

## Cuándo usarla
Al crear un módulo, separar responsabilidades, decidir dónde vive una pieza de lógica o revisar una propuesta de arquitectura.

## Vocabulario (úsalo literal en propuestas y revisiones)
- **Módulo**: cualquier cosa con interfaz e implementación (función, clase, archivo, paquete).
- **Interfaz**: todo lo que el llamador debe saber: firma, invariantes, orden, errores, configuración.
- **Profundidad**: mucho comportamiento detrás de una interfaz pequeña = módulo **profundo**. Interfaz casi tan compleja como lo que oculta = **superficial**.
- **Costura (seam)**: punto donde se puede cambiar el comportamiento sin editar el llamador.
- **Adaptador**: implementación concreta enchufada en una costura (PDO real, doble en memoria).
- **Palanca**: cuánto obtienen los llamadores por cada concepto de la interfaz. **Localidad**: cuánto del cambio y de los bugs queda en un solo sitio.

## Principios
1. **Prueba de borrado**: imagina borrar el módulo. Si la complejidad reaparece repartida en muchos llamadores, el módulo se ganaba el sitio. Si solo se mueve, era un paso de más.
2. **La interfaz es la superficie de prueba**: prueba el comportamiento observable a través de ella, no el estado interno.
3. **Un adaptador = costura hipotética; dos = real.** No crees una interfaz o puerto sin al menos dos implementaciones justificadas (normalmente producción y prueba).
4. Dependencias hacia adentro: el dominio no conoce PDO ni HTTP; se le inyecta lo que necesite.

## Pasos
1. Traza el flujo: entrada (HTTP o herramienta MCP) → validación → caso de uso → persistencia → respuesta.
2. Separa tres capas: transporte (`api/*.php`, handlers MCP), lógica de negocio (sin I/O directo) y acceso a datos (PDO). La lógica no lee `$_REQUEST` ni imprime JSON.
3. Clasifica cada dependencia del caso de uso (detalle en `references/profundizar.md`):
   en proceso · sustituible local (SQLite temporal) · remota propia (puerto + adaptador) · externa (puerto + doble).
4. PHP 8.2: `declare(strict_types=1)`, tipos en parámetros y retorno, `readonly` para valores, enums para estados, `match` en lugar de cadenas de `if`.
5. TypeScript (MCP): valida la entrada con un esquema por herramienta, devuelve `isError: true` con mensaje accionable y no mezcles el cliente HTTP con la definición de herramientas.
6. Escribe primero la interfaz pública (firmas, invariantes, errores) y luego el cuerpo. Si la decisión es cara de revertir, **diséñala dos veces**: esboza 2-3 interfaces radicalmente distintas (mínima, flexible, optimizada para el llamador común) y compáralas por profundidad y localidad antes de elegir.
7. Un archivo = una razón para cambiar. Si supera ~300 líneas o mezcla capas, divídelo, pero sin crear módulos superficiales.

## Anti-patrones
- Archivos "dios" que consultan BD, validan y formatean la respuesta.
- Interfaz o puerto con una sola implementación y sin prueba que la use.
- Extraer funciones puras solo para testear mientras los bugs viven en cómo se llaman (sin localidad).
- Lógica duplicada entre la API PHP y el MCP en vez de una función compartida.
- Mantener pruebas unitarias de módulos superficiales que ya cubre la interfaz profundizada.

## Cómo verificar
- `php -l` sobre cada archivo tocado y `tsc --noEmit` o el linter.
- Árbol de archivos nuevos o movidos con una frase de responsabilidad por cada uno.
- `grep -nE 'PDO|\$_(GET|POST|REQUEST)|echo ' <carpeta-dominio>` sin resultados.
- Para cada interfaz nueva: los dos adaptadores que la justifican, o el motivo de no tenerlos.

## Reglas AgileForge
1. Respeta los ADR del tablero (`list_decisions`); si una propuesta contradice uno, dilo explícitamente y justifica reabrirlo.
2. Una decisión de arquitectura difícil de revertir se registra con `record_decision`.
3. Adjunta árbol, `grep` y resultado del linter en `submit_for_review`.

## Fuentes y licencias
- Vocabulario de módulos profundos, prueba de borrado, regla de costuras y "diseñar dos veces" adaptados de `mattpocock/skills` codebase-design (MIT), que a su vez cita a Ousterhout.
- Consultado como contraste `wshobson/agents` architecture-patterns (MIT); no se incorporó texto.
- Base AgileForge previa (capas PHP/MCP) conservada. Texto redactado de nuevo en español.
