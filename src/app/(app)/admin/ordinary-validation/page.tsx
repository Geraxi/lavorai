import { PageTitle } from "../_ui";
import {OwnerValidationPanel} from './panel';
export const dynamic='force-dynamic';
export default function Page(){return <div className="adm-page adm-diagnostic-page"><PageTitle title="Ordinary application validation" /><OwnerValidationPanel/></div>;}
