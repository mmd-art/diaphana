import { Stage } from './stage/Stage'
import { VisitActivity } from './stage/VisitActivity'
import { visitInAddress } from './stage/takeHome'

export default function App() {
  const activity = visitInAddress(window.location.search, "activity")
  if (activity) return <VisitActivity visitId={activity} />
  return <Stage />
}
