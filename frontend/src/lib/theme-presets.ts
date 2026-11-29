/**
 * Los 4 temas de marca prearmados, ofrecidos como punto de partida rápido
 * en el panel admin — un dueño de minimarket no tiene por qué saber elegir
 * un hex a mano. Igual puede sobreescribir con el selector de color libre;
 * estos valores son solo los que precargan `primaryColor`/`secondaryColor`.
 *
 * Colores ya verificados contra WCAG 2.1 AA en la vitrina de paletas
 * (texto blanco/negro elegido en runtime vía `bestForeground`, nunca
 * hardcodeado — ver contrast.ts).
 */
export interface ThemePreset {
  id: string
  name: string
  description: string
  primaryColor: string
  secondaryColor: string
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'kardex',
    name: 'Kardex',
    description: 'Índigo + fucsia — seria y tecnológica.',
    primaryColor: '#4F46E5',
    secondaryColor: '#C026D3',
  },
  {
    id: 'mostrador',
    name: 'Mostrador',
    description: 'Verde azulado + rosa coral — fresca, de cara al público.',
    primaryColor: '#0D9488',
    secondaryColor: '#FB7185',
  },
  {
    id: 'turno',
    name: 'Turno',
    description: 'Azul marino + naranja vívido — clásica de punto de venta.',
    primaryColor: '#1D4ED8',
    secondaryColor: '#F97316',
  },
  {
    id: 'boleta',
    name: 'Boleta',
    description: 'Ciruela + lima — la opción con más carácter.',
    primaryColor: '#7E22CE',
    secondaryColor: '#A3E635',
  },
]
