# RationMart -> Snowflake, step 6 (optional): a small dashboard in Streamlit in Snowflake.
# In Snowsight: Projects > Streamlit > + Streamlit App, choose database RATIONMART, schema ANALYTICS,
# warehouse RATION_WH, then replace the sample code with this file and press Run.

import streamlit as st
from snowflake.snowpark.context import get_active_session

session = get_active_session()

st.title("RationMart: store analytics (simulated data)")

stores = [r["STORE_CODE"] for r in session.sql(
    "SELECT DISTINCT STORE_CODE FROM RATIONMART.ANALYTICS.DAILY_SALES ORDER BY 1").collect()]
store = st.selectbox("Store", ["All stores"] + stores)
where = "" if store == "All stores" else f"WHERE STORE_CODE = '{store}'"

daily = session.sql(f"""
    SELECT ORDER_DATE_IST, SUM(REVENUE_INR) AS REVENUE_INR, SUM(DELIVERED_ORDERS) AS ORDERS
    FROM RATIONMART.ANALYTICS.DAILY_SALES {where}
    GROUP BY ORDER_DATE_IST ORDER BY ORDER_DATE_IST""").to_pandas()

c1, c2 = st.columns(2)
c1.metric("Revenue (Rs)", f"{daily['REVENUE_INR'].sum():,.0f}")
c2.metric("Delivered orders", f"{int(daily['ORDERS'].sum()):,}")

st.subheader("Revenue per day")
st.line_chart(daily, x="ORDER_DATE_IST", y="REVENUE_INR")

st.subheader("On-time delivery by month")
ontime = session.sql(f"""
    SELECT MONTH_IST, ROUND(AVG(ON_TIME_PCT), 2) AS ON_TIME_PCT
    FROM RATIONMART.ANALYTICS.ON_TIME_DELIVERY {where}
    GROUP BY MONTH_IST ORDER BY MONTH_IST""").to_pandas()
st.bar_chart(ontime, x="MONTH_IST", y="ON_TIME_PCT")

st.subheader("Best sellers, last 90 days (all stores)")
st.dataframe(session.sql(
    "SELECT PRODUCT, DEPARTMENT, UNITS, REVENUE_INR FROM RATIONMART.ANALYTICS.TOP_PRODUCTS_90D "
    "ORDER BY UNITS DESC LIMIT 10").to_pandas())
