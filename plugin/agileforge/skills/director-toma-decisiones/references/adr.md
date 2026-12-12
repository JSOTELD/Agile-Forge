# ADR en AgileForge: ciclo de vida

## Estados disponibles en `record_decision`
`proposed` → `accepted` → `deprecated`, o `proposed` → `rejected`. El valor por defecto es `accepted`.

El MCP no tiene estado `superseded`. Para sustituir una decisión:
1. Crea la nueva con `status: accepted` y en `context` escribe "Sustituye a <ID antiguo>" y el motivo.
2. La API de decisiones solo admite GET y POST: no puedes marcar la antigua como `deprecated`. Déjalo dicho en la nueva y en un comentario de la historia; una persona la depreca desde el panel.
3. Nunca borres ni reescribas una decisión aceptada: el historial es el valor del registro.

## Cuándo usar `proposed`
- La decisión espera la aprobación de un humano o de QA.
- Es irreversible o tiene implicaciones legales o de coste y falta contraste.
- Se revisa en la siguiente reunión (`start_meeting`) y se cierra con `accepted` o `rejected`.

## Señales de un buen ADR
- Se entiende sin haber estado en la conversación.
- Nombra al menos una alternativa descartada y por qué.
- Las consecuencias incluyen lo que empeora.
- Dice cómo se revertiría y qué dato haría cambiar de opinión.
