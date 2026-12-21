import { Link } from 'react-router-dom'
import logoJour from '../assets/logo-jour.webp'
import logoNuit from '../assets/logo-nuit.webp'
import { useTheme } from '../theme'

export function Logo() {
  const [theme] = useTheme()
  return (
    <Link to="/" className="logo logo-link" aria-label="Yaka Farm, retour à l’accueil">
      <img src={theme === 'nuit' ? logoNuit : logoJour} alt="" width={40} height={40} />
      <span>Yaka Farm</span>
    </Link>
  )
}
