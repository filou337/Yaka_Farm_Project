import logoJour from '../assets/logo-jour.webp'
import logoNuit from '../assets/logo-nuit.webp'
import { useTheme } from '../theme'

export function Logo() {
  const [theme] = useTheme()
  return (
    <span className="logo">
      <img src={theme === 'nuit' ? logoNuit : logoJour} alt="" width={40} height={40} />
      <span>Yaka Farm</span>
    </span>
  )
}
