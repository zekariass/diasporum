import { Card, Empty, PageBody, PageHeader } from "./ui";

/** Shown in place of a shop page when the account has no shop, or the member's role doesn't include the page. */
export function NoShop({ title, account }: { title: string; account: string }) {
  return (
    <>
      <PageHeader title={title} />
      <PageBody>
        <Card flush>
          <Empty title={`${account} has no shop yet`}>Open one under Sell in the Diasporum app, then run it from here.</Empty>
        </Card>
      </PageBody>
    </>
  );
}

export function NotYourRole({ title, what }: { title: string; what: string }) {
  return (
    <>
      <PageHeader title={title} />
      <PageBody>
        <Card flush>
          <Empty title={`Your role doesn't include ${what}`}>Ask an owner or administrator of this business if you need it.</Empty>
        </Card>
      </PageBody>
    </>
  );
}
