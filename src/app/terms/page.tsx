import { Card } from "@/components/ui";

export const metadata = { title: "Terms and safety · UniConnect" };

export default function Terms() {
  return (
    <Card className="space-y-4 text-sm leading-6">
      <h1 className="text-xl font-semibold">Terms and safety</h1>
      <p>UniConnect helps verified UCR students find others making the same trip. We don&apos;t provide, book or pay for rides, and we aren&apos;t affiliated with UC Riverside.</p>
      <h2 className="font-semibold">Staying safe</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Meet at a public pickup spot, such as the Bell Tower or a residence hall entrance.</li>
        <li>Share your ride details with a friend before you leave.</li>
        <li>Check the driver and plate in your Uber or Lyft app before getting in.</li>
        <li>Report anyone who makes you uncomfortable. Reports are reviewed within 24 hours, and you can block someone at any time.</li>
        <li>In an emergency, call 911. UCR Police: (951) 827-5222.</li>
      </ul>
      <h2 className="font-semibold">Paying</h2>
      <p>One rider books and pays the rideshare. Others pay that rider back directly. UniConnect never holds money and can&apos;t resolve payment disputes.</p>
      <h2 className="font-semibold">Driving other students</h2>
      <p>
        If you drive, riders only share the real cost of gas, tolls and parking, split equally with you. You can&apos;t charge more than that or
        make a profit, and UniConnect caps the amount you can enter. Driving for profit can break your insurance policy and California rules for paid
        drivers. Make sure you have a valid license and insurance.
      </p>
      <h2 className="font-semibold">Ratings</h2>
      <p>After a ride you can rate the people you rode with. Others only see an average once you have 3 ratings. Comments go only to UniConnect staff.</p>
      <h2 className="font-semibold">Your data</h2>
      <p>
        We store your UCR email, name, optional Venmo handle and phone number, your trips and ratings, and basic usage events (for example
        &quot;posted a trip&quot;) to improve matching. Trips are deleted 90 days after they end and usage events after a year. If you search a custom
        address, other students only see the area until you&apos;re matched; your ride group sees the address. If you add a phone number, we only text
        you on ride days. Reply STOP to any text to opt out.
      </p>
    </Card>
  );
}
