import { assistedReviewEnabled } from "@/lib/assisted-review-feature";
import {notFound} from 'next/navigation';
import {AssistedWorkspace} from './workspace';
export default async function Page({params}:{params:Promise<{id:string}>}){
 if(!assistedReviewEnabled())notFound();
 return <AssistedWorkspace jobId={(await params).id}/>;
}
