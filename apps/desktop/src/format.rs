use chrono::{DateTime, Local};

fn add_thousands(raw: &str) -> String {
    let (sign, unsigned) = if let Some(rest) = raw.strip_prefix('-') {
        ("-", rest)
    } else {
        ("", raw)
    };
    let (integer, fraction) = unsigned.split_once('.').unwrap_or((unsigned, ""));
    let mut grouped = String::new();
    for (index, ch) in integer.chars().enumerate() {
        if index > 0 && (integer.len() - index) % 3 == 0 {
            grouped.push(',');
        }
        grouped.push(ch);
    }
    if fraction.is_empty() {
        format!("{sign}{grouped}")
    } else {
        format!("{sign}{grouped}.{fraction}")
    }
}

pub fn format_number(value: f64, digits: usize) -> String {
    if !value.is_finite() {
        return "—".to_owned();
    }
    let raw = format!("{value:.digits$}");
    add_thousands(&raw)
}

pub fn format_money(value: f64) -> String {
    let value = if value.is_finite() { value } else { 0.0 };
    format!("¥{}", format_number(value, 2))
}

pub fn format_signed_money(value: f64) -> String {
    if !value.is_finite() {
        return "—".to_owned();
    }
    let sign = if value > 0.0 {
        "+"
    } else if value < 0.0 {
        "−"
    } else {
        ""
    };
    format!("{sign}¥{}", format_number(value.abs(), 2))
}

pub fn format_percent(value: f64) -> String {
    if !value.is_finite() {
        return "—".to_owned();
    }
    let sign = if value > 0.0 {
        "+"
    } else if value < 0.0 {
        "−"
    } else {
        ""
    };
    format!("{sign}{:.2}%", value.abs() * 100.0)
}

pub fn format_percent_points(value: f64) -> String {
    if !value.is_finite() {
        return "—".to_owned();
    }
    let sign = if value > 0.0 {
        "+"
    } else if value < 0.0 {
        "−"
    } else {
        ""
    };
    format!("{sign}{:.2}%", value.abs())
}

pub fn format_weight(value: f64) -> String {
    let value = if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    };
    format!("{:.1}%", value * 100.0)
}

pub fn format_datetime(value: Option<&str>) -> String {
    let Some(value) = value.filter(|value| !value.trim().is_empty()) else {
        return "—".to_owned();
    };
    match DateTime::parse_from_rfc3339(value) {
        Ok(datetime) => datetime
            .with_timezone(&Local)
            .format("%Y/%m/%d %H:%M:%S")
            .to_string(),
        Err(_) => value.to_owned(),
    }
}

pub fn format_chart_date(date: &str) -> String {
    date.get(5..)
        .map(|rest| rest.replacen('-', "/", 1))
        .unwrap_or_else(|| date.to_owned())
}

pub fn format_chart_date_hyphen(date: &str) -> String {
    date.get(5..).unwrap_or(date).to_owned()
}

pub fn format_chart_time(value: &str) -> String {
    match DateTime::parse_from_rfc3339(value) {
        Ok(datetime) => datetime.with_timezone(&Local).format("%H:%M").to_string(),
        Err(_) => value.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn money_and_percent_formatting() {
        assert_eq!(format_money(1234567.891), "¥1,234,567.89");
        assert_eq!(format_signed_money(-103.94), "−¥103.94");
        assert_eq!(format_percent(0.1234), "+12.34%");
        assert_eq!(format_percent_points(-1.28), "−1.28%");
        assert_eq!(format_weight(0.4326), "43.3%");
        assert_eq!(format_number(95.969289, 4), "95.9693");
    }

    #[test]
    fn chart_date_labels() {
        assert_eq!(format_chart_date("2026-12-17"), "12/17");
        assert_eq!(format_chart_date_hyphen("2026-12-17"), "12-17");
        assert_eq!(format_chart_date("bad"), "bad");
        assert_eq!(format_chart_time("bad"), "bad");
    }
}
