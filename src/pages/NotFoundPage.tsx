import { Button } from '../components/ui/button'
import { PageStateScreen } from '../components/ui/page'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/navigate'

/** An address nobody knows (src/lib/appPaths.ts), signed in or not. The way
 *  back is `/`: one's canvases, or the sign-in form. */
export function NotFoundPage() {
  const t = useT()
  return (
    <PageStateScreen
      title={t('shell.pageNotFoundTitle')}
      description={t('shell.pageNotFoundBody')}
      action={
        <Button variant="clear" size="lg" onClick={() => navigate('/')}>
          {t('canvas.backToCanvases')}
        </Button>
      }
    />
  )
}
