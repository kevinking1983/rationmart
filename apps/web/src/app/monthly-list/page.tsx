import { redirect } from "next/navigation";

/**
 * firstlist build (0149): the address Home's "Start a list" opens on the app and the website. On the website the
 * first monthly list lives on Account > Your monthly list (/account/plan), which shows the questions while no list
 * is saved (and to visitors) and the list after that.
 */
export default function FirstListPage() {
  redirect("/account/plan");
}
