# Plantilla de GDD por sistema

```markdown
# Sistema: <nombre>
Estado: borrador | en revisión | aprobado    Responsable: <rol>

## 1. Resumen (≤3 frases)
## 2. Fantasía del jugador (1 frase)
## 3. Reglas
- Regla numerada, una acción o condición por línea.
## 4. Estados
| Estado | Entra cuando | Sale cuando | Qué puede hacer el jugador |
## 5. Interacciones
| Otro sistema | Qué recibe | Qué envía |
## 6. Fórmulas
`daño = base × (1 + fuerza/100) × multiplicador_crítico`
| Variable | Unidad | Rango | Origen |
Ejemplo resuelto: base 10, fuerza 50, crítico 1.5 → 10 × 1.5 × 1.5 = 22.5
## 7. Casos límite
0 · máximo · negativo · empate · pausa/desconexión a mitad · entrada repetida
## 8. Dependencias (sistemas, assets, servicios)
## 9. Parámetros ajustables
| Parámetro | Defecto | Rango seguro | Efecto al subir |
## 10. Sensación de juego
Respuesta a la entrada (ms), anticipación, impacto, recuperación, feedback de cámara/sonido.
## 11. UI y feedback
Qué ve y oye el jugador en cada estado; cómo se comunica sin color solo.
## 12. Criterios de aceptación
- Dado <situación>, cuando <acción>, entonces <resultado medible>.
```

## Documento de concepto (una página)
Título provisional · logline jugable · fantasía · pilares · bucle principal · público y plataforma · referencias de comparación (qué tomamos y qué evitamos) · riesgos principales · alcance del prototipo (≤7 funciones).
