---
name: terms-and-disclaimers
description: Úsala cuando redactes o revises términos de uso, política de privacidad o cookies, descargos de responsabilidad, avisos de IA o textos de venta, precios y reclamos para consumidores.
title: "Términos, avisos y consumidor"
category: legal
level: Principal
status: active
tags: ["AgileForge","legal","consumidor"]
---
<!-- af-audit: familia-7 -->

# Términos, avisos y consumidor

> **Aviso:** esta skill ayuda a redactar borradores y **no sustituye la asesoría de un abogado** colegiado. Todo texto legal sale marcado como borrador hasta que un profesional lo valide.

## Cuándo usarla
Al publicar una web, app o tienda: términos y condiciones, política de privacidad y cookies, descargos, devoluciones, precios y promociones, avisos de contenido generado con IA. Para saber qué ley de datos aplica usa `legal-frameworks`; para la revisión final, `compliance-sentinel`.

## Regla de cita (obligatoria)
Cada cláusula que responda a una obligación legal lleva en el borrador una nota con **norma + artículo + vigencia**. Si no lo confirmaste, márcala "artículo a verificar en fuente oficial". Nunca inventes números de artículo.

## Pasos
1. **Identidad y estructura:** razón social, RUC o identificación, domicilio y contacto; qué ofreces; obligaciones del usuario; precios y pagos; entrega; devoluciones; responsabilidad; propiedad intelectual; ley aplicable y jurisdicción; fecha de vigencia y versión.
2. **Perú, consumidor (Ley 29571, Código de Protección y Defensa del Consumidor):** información veraz, clara y oportuna sobre producto y condiciones; precio total con impuestos; sin cláusulas abusivas (arts. 49-50, a verificar) ni publicidad engañosa.
3. **Libro de Reclamaciones:** obligatorio para proveedores con establecimiento; en tiendas en línea, versión virtual con enlace visible (Ley 29571, art. 150 y su reglamento; plazo de respuesta de 15 días hábiles improrrogables según el reglamento, D.S. 101-2022-PCM, a verificar: la norma se ha modificado varias veces).
4. **Precio y promociones:** total antes del pago; vigencia, stock y condiciones de cada promoción visibles junto al anuncio.
5. **Descargos honestos:** limita responsabilidad solo en lo que la ley permite; no excluyas garantías legales. Si das orientación (salud, finanzas, legal), di que no es asesoría profesional.
6. **Privacidad y cookies:** enlaza la política (contenido mínimo en D.S. 016-2024-JUS, art. 7); en la UE, cookies no esenciales solo con consentimiento previo (Directiva 2002/58/CE, art. 5.3), rechazar tan fácil como aceptar; en Perú no hay regla de cookies tan explícita: informa su uso y finalidad en la política de privacidad y aplica el consentimiento del D.S. 016-2024-JUS si la cookie trata datos personales (a verificar).
7. **IA:** si el producto genera texto, voz o imagen con IA, dilo en los términos y junto al resultado cuando pueda confundirse con contenido humano o con una persona real (ver `compliance-sentinel`).
8. **Aceptación y evidencia:** casilla sin premarcar; guarda versión, fecha y usuario. Versiona los textos y avisa los cambios relevantes antes de que apliquen.

Plantilla de esqueleto: `references/esqueleto-terminos.md`.

## Anti-patrones
- Letra pequeña que contradice el anuncio.
- Cargos no informados al final del pago.
- "No se aceptan devoluciones" absoluto.
- Libro de Reclamaciones escondido o inexistente.
- Copiar términos de otra empresa sin adaptarlos (además, pueden tener derechos de autor).
- Publicar el borrador sin la marca de revisión legal resuelta.

## Cómo verificar
- Rutas de las páginas legales y enlace al Libro de Reclamaciones visible en el pie.
- Checklist del paso 1 con la ubicación de cada campo en el texto.
- Cada cláusula obligatoria con su cita o la marca "a verificar".
- Registro de aceptación (versión + fecha) en la base de datos o el diseño.

## Reglas AgileForge
1. Entrega con `submit_for_review` adjuntando rutas y checklist. Si tu agente no tiene esa herramienta (legal-compliance), usa `add_comment` y pide revisión a QA.
2. Los textos se marcan "BORRADOR: requiere revisión legal" hasta que un humano lo apruebe en la web.
3. Las decisiones de jurisdicción, devoluciones y retención se registran con `record_decision`.

## Fuentes y licencias
- Normas: Ley 29571 (Código de Protección y Defensa del Consumidor); D.S. 016-2024-JUS; Reglamento (UE) 2016/679 y Directiva 2002/58/CE (cookies).
- Adaptado de `phuryn/pm-skills` (MIT), privacy-policy: inventario previo y marcas de revisión legal.
- Adaptado de `anthropics/knowledge-work-plugins` (Apache-2.0), legal: formato de veredicto y escalado.
- Contrastado con `alirezarezvani/claude-skills` (MIT), gdpr-dsgvo-expert.
- Texto redactado de nuevo en español.
