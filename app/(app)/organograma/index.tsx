import { ModuleGate } from '../../../components/ModuleGate';
import OrganogramaModule from '../../../modules/organograma/OrganogramaModule';

export default function OrganogramaRoute() {
  return <ModuleGate id="organograma" nome="Organograma"><OrganogramaModule /></ModuleGate>;
}
