import unittest

from facts import tidy_fee, tidy_hours


class Hours(unittest.TestCase):
    def test_names_the_closed_day_instead_of_the_open_range(self):
        self.assertEqual(tidy_hours("Tue–Sun 10:00–17:00"), "10:00–17:00, closed Mon")
        self.assertEqual(tidy_hours("Thu–Mon 10:00–17:00, Wed closed"), "10:00–17:00, closed Tue and Wed")
        self.assertEqual(tidy_hours("Mon closed, Tue–Sun 10:00–17:00"), "10:00–17:00, closed Mon")

    def test_moves_a_whole_closed_range_or_list(self):
        self.assertEqual(tidy_hours("Mon–Wed closed, Thu–Sun 10:00–16:30"), "closed Mon–Wed, Thu–Sun 10:00–16:30")
        self.assertEqual(tidy_hours("Daily 9:00–17:00, Mon,holidays closed"), "Daily 9:00–17:00, closed Mon, holidays")
        self.assertEqual(tidy_hours("9:00–17:00, Dec29–Jan 3 closed"), "9:00–17:00, closed Dec 29–Jan 3")
        self.assertEqual(tidy_hours("9:30–17:00, 2nd and 4th Mon closed"), "9:30–17:00, closed 2nd and 4th Mon")
        self.assertEqual(tidy_hours("Sun–Mon closed, Tue–Sat 10:00–18:00"), "closed Sun–Mon, Tue–Sat 10:00–18:00")

    def test_handles_a_lunch_break(self):
        self.assertEqual(tidy_hours("Tue-Sun 09:00-11:30 13:30-16:00, Mondays closed"), "9:00–11:30, 13:30–16:00, closed Mon")

    def test_keeps_a_range_that_closes_more_than_two_days(self):
        self.assertEqual(tidy_hours("Fri–Sun 10:00–16:00"), "Fri–Sun 10:00–16:00")

    def test_keeps_the_day_range_when_other_days_have_their_own_hours(self):
        s = "Mon–Fri 6:15–7:00, Sat 16:30–18:00, Sun 6:00–18:00"
        self.assertEqual(tidy_hours(s), s)

    def test_dashes_month_ranges(self):
        self.assertEqual(tidy_hours("Mar-Nov 8:30–17:00; Dec-Feb 9:00–16:30"), "Mar–Nov 8:30–17:00; Dec–Feb 9:00–16:30")

    def test_puts_closing_dates_after_the_hours_without_leading_zeros(self):
        self.assertEqual(tidy_hours("Daily 9:00–17:00, Dec 29-Jan 01 closed"), "Daily 9:00–17:00, closed Dec 29–Jan 1")
        self.assertEqual(tidy_hours("Dec 01-Apr 30 Daily 6:00–18:00"), "Dec 1–Apr 30 Daily 6:00–18:00")

    def test_uses_en_dashes_for_day_ranges(self):
        self.assertEqual(tidy_hours("Tue-Sun 10:00–19:30 (until 18:00 during events)"),
                         "10:00–19:30, closed Mon (until 18:00 during events)")


class Fee(unittest.TestCase):
    def test_writes_currency_as_a_symbol(self):
        self.assertEqual(tidy_fee("500 JPY"), "¥500")
        self.assertEqual(tidy_fee("30 yuan"), "¥30")
        self.assertEqual(tidy_fee("¥1800"), "¥1,800")
        self.assertEqual(tidy_fee("Price is free"), "Free")
        self.assertEqual(tidy_fee("500 JPY;300 JPY"), "¥500, ¥300")
        self.assertEqual(tidy_fee("600 JPY/adult;300 JPY/child"), "¥600 adults, ¥300 children")

    def test_drops_lead_ins_and_exclamations(self):
        self.assertEqual(tidy_fee("Admission fee is ¥500 for adults"), "¥500 for adults")
        self.assertEqual(tidy_fee("Entrance fee: ¥400"), "¥400")
        self.assertEqual(tidy_fee("¥10 (+¥10 to see the statues!)"), "¥10 (+¥10 to see the statues)")

    def test_leaves_house_style_alone(self):
        for s in ("Free", "Admission charged", "¥1,000", "Adults ¥800, 65+ ¥400"):
            self.assertEqual(tidy_fee(s), s)


if __name__ == "__main__":
    unittest.main()
